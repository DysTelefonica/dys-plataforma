import type { Columna } from "../shared/tablero";

/*
 * Mover una tarjeta con el dedo. El `draggable` nativo no arranca con el tacto, así que se hace aquí con
 * eventos táctiles: el dedo quieto sobre la tarjeta ESPERA_MS la levanta; si se mueve antes, es un
 * desplazamiento normal y no se toca. Ya levantada, se impide el desplazamiento (`touchmove` no pasivo), el
 * tablero y la página se desplazan solos en los bordes y soltar sobre una columna hace lo mismo que soltar
 * con el ratón. Cualquier otra cosa cancela sin cambiar nada.
 */

/** Cuánto hay que mantener el dedo quieto para levantar la tarjeta. */
export const ESPERA_MS = 400;
/** Lo que puede moverse el dedo sin que se tome por un desplazamiento. */
export const TOLERANCIA_PX = 10;
/** Ancho de la franja del borde donde empieza el desplazamiento automático. */
export const ZONA_BORDE_PX = 56;
/** Lo más rápido que se desplaza: píxeles por fotograma, en el mismo borde. */
export const VELOCIDAD_MAXIMA = 16;

/** Si el dedo, desde donde bajó, ya se ha movido lo bastante para ser un desplazamiento. */
export const esDesplazamiento = (dx: number, dy: number): boolean =>
  Math.hypot(dx, dy) > TOLERANCIA_PX;

/**
 * Píxeles por fotograma con que desplazar según dónde está el dedo entre `inicio` y `fin` (negativo, hacia el
 * principio): nada en el centro, más rápido cuanto más cerca del borde.
 */
export function velocidadBorde(
  posicion: number,
  inicio: number,
  fin: number,
  zona = ZONA_BORDE_PX,
  maxima = VELOCIDAD_MAXIMA,
): number {
  if (posicion < inicio + zona) return -maxima * Math.min(1, (inicio + zona - posicion) / zona);
  if (posicion > fin - zona) return maxima * Math.min(1, (posicion - (fin - zona)) / zona);
  return 0;
}

const columnaBajo = (x: number, y: number): HTMLElement | null =>
  document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-columna]") ?? null;

/**
 * Atiende el tacto sobre una tarjeta; `alSoltar` recibe la columna donde se suelta. Devuelve la función que lo
 * desconecta. Los oyentes son nativos porque React registra `touchmove` como pasivo y entonces no se puede
 * impedir el desplazamiento.
 */
export function conectarArrastreTactil(
  tarjeta: HTMLElement,
  alSoltar: (destino: Columna) => void,
): () => void {
  let dedo: number | null = null;
  let [x0, y0, x, y] = [0, 0, 0, 0];
  let levantada = false;
  let espera: ReturnType<typeof setTimeout> | undefined;
  let fotograma = 0;
  let sobre: HTMLElement | null = null;
  let agarre = { x: 0, y: 0 };

  const marcar = () => {
    const ahora = columnaBajo(x, y);
    if (ahora === sobre) return;
    sobre?.removeAttribute("data-sobre");
    ahora?.setAttribute("data-sobre", "true");
    sobre = ahora;
  };
  const colocar = () => {
    tarjeta.style.left = `${x - agarre.x}px`;
    tarjeta.style.top = `${y - agarre.y}px`;
    marcar();
  };

  const desplazar = () => {
    const tablero = tarjeta.closest<HTMLElement>(".bw");
    if (tablero) {
      const caja = tablero.getBoundingClientRect();
      const horizontal = velocidadBorde(
        x,
        Math.max(caja.left, 0),
        Math.min(caja.right, innerWidth),
      );
      if (horizontal) tablero.scrollLeft += horizontal;
    }
    const vertical = velocidadBorde(y, 0, innerHeight);
    if (vertical) window.scrollBy(0, vertical);
    marcar();
    fotograma = requestAnimationFrame(desplazar);
  };

  const levantar = () => {
    const caja = tarjeta.getBoundingClientRect();
    agarre = { x: x - caja.left, y: y - caja.top };
    // La tarjeta sale del flujo: su hueco se queda con la altura que tenía.
    const hueco = tarjeta.parentElement;
    if (hueco) hueco.style.minHeight = `${caja.height}px`;
    tarjeta.style.width = `${caja.width}px`;
    tarjeta.setAttribute("data-alzada", "");
    levantada = true;
    getSelection()?.removeAllRanges();
    colocar();
    fotograma = requestAnimationFrame(desplazar);
  };

  /** Deja todo como estaba, se haya soltado o cancelado. */
  const terminar = () => {
    clearTimeout(espera);
    cancelAnimationFrame(fotograma);
    sobre?.removeAttribute("data-sobre");
    sobre = null;
    tarjeta.removeAttribute("data-alzada");
    tarjeta.removeAttribute("data-tocando");
    for (const propiedad of ["left", "top", "width"]) tarjeta.style.removeProperty(propiedad);
    tarjeta.parentElement?.style.removeProperty("min-height");
    // Vuelve a ser arrastrable con el ratón.
    tarjeta.draggable = true;
    levantada = false;
    dedo = null;
  };

  const dePunto = (lista: TouchList) =>
    Array.from(lista).find((toque) => toque.identifier === dedo);

  const alBajar = (ev: TouchEvent) => {
    if (dedo !== null) return;
    const toque = ev.changedTouches[0];
    if (!toque) return;
    dedo = toque.identifier;
    [x0, y0, x, y] = [toque.clientX, toque.clientY, toque.clientX, toque.clientY];
    // Sin selección de texto ni menú del sistema, y sin `dragstart` nativo, que arrancaría a la vez.
    tarjeta.setAttribute("data-tocando", "");
    tarjeta.draggable = false;
    espera = setTimeout(levantar, ESPERA_MS);
  };
  const alMover = (ev: TouchEvent) => {
    const toque = dePunto(ev.changedTouches);
    if (!toque) return;
    if (!levantada) {
      if (esDesplazamiento(toque.clientX - x0, toque.clientY - y0)) terminar();
      return;
    }
    if (ev.cancelable) ev.preventDefault();
    [x, y] = [toque.clientX, toque.clientY];
    colocar();
  };
  const alSubir = (ev: TouchEvent) => {
    if (!dePunto(ev.changedTouches)) return;
    if (!levantada) return terminar();
    // Evita el clic que el navegador generaría al soltar.
    if (ev.cancelable) ev.preventDefault();
    const destino = sobre?.dataset.columna as Columna | undefined;
    terminar();
    if (destino) alSoltar(destino);
  };
  // Un segundo dedo, en cualquier punto de la pantalla, cancela.
  const otroDedo = (ev: TouchEvent) => {
    if (dedo !== null && ev.touches.length > 1) terminar();
  };
  const alCancelar = () => {
    if (dedo !== null) terminar();
  };
  const alTeclear = (ev: KeyboardEvent) => {
    if (ev.code === "Escape" && dedo !== null) terminar();
  };
  const sinMenu = (ev: Event) => {
    if (dedo !== null) ev.preventDefault();
  };
  const sinArrastreNativo = (ev: Event) => {
    if (dedo === null) return;
    ev.preventDefault();
    ev.stopPropagation();
  };

  // `touchstart` también no pasivo: con uno pasivo el navegador empieza a desplazar igualmente y el `preventDefault`
  // de `touchmove` ya no lo detiene.
  tarjeta.addEventListener("touchstart", alBajar, { passive: false });
  tarjeta.addEventListener("touchmove", alMover, { passive: false });
  tarjeta.addEventListener("touchend", alSubir, { passive: false });
  tarjeta.addEventListener("touchcancel", alCancelar);
  document.addEventListener("touchstart", otroDedo, { passive: true });
  tarjeta.addEventListener("contextmenu", sinMenu);
  tarjeta.addEventListener("dragstart", sinArrastreNativo, true);
  document.addEventListener("keydown", alTeclear);
  window.addEventListener("pagehide", alCancelar);
  document.addEventListener("visibilitychange", alCancelar);
  return () => {
    tarjeta.removeEventListener("touchstart", alBajar);
    tarjeta.removeEventListener("touchmove", alMover);
    tarjeta.removeEventListener("touchend", alSubir);
    tarjeta.removeEventListener("touchcancel", alCancelar);
    document.removeEventListener("touchstart", otroDedo);
    tarjeta.removeEventListener("contextmenu", sinMenu);
    tarjeta.removeEventListener("dragstart", sinArrastreNativo, true);
    document.removeEventListener("keydown", alTeclear);
    window.removeEventListener("pagehide", alCancelar);
    document.removeEventListener("visibilitychange", alCancelar);
    if (dedo !== null) terminar();
  };
}
