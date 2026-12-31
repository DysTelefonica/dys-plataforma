import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  type ArticuloAyuda,
  accionTecladoAyuda,
  articulosContextuales,
  ETIQUETAS_CATEGORIA,
  filtrarPorRol,
  hayDialogoModalAbierto,
  TEXTO_SIN_GUIAS_PANTALLA,
} from "./ayuda";
import { type Enlace, enlaceHtml } from "./enlace";
import { TRAZOS_COMUNES, Trazo } from "./Icon";

const CLAVE_ATAJO_AYUDA = "dys.ayuda.atajo";

const TIPOS_INPUT_NO_EDITABLES = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "image",
  "file",
  "color",
  "range",
]);

/** Indica si el elemento enfocado recibe escritura de texto (para no interferir con el atajo «?»). */
export function esElementoEditable(elemento: Element | null): boolean {
  if (!elemento) return false;
  const etiqueta = elemento.tagName.toUpperCase();
  if (etiqueta === "TEXTAREA" || etiqueta === "SELECT") return true;
  if (etiqueta === "INPUT") {
    const tipo = ((elemento as HTMLInputElement).type || "text").toLowerCase();
    return !TIPOS_INPUT_NO_EDITABLES.has(tipo);
  }
  return (elemento as HTMLElement).isContentEditable === true;
}

function leerAtajoActivo(): boolean {
  try {
    return window.localStorage.getItem(CLAVE_ATAJO_AYUDA) !== "0";
  } catch {
    return true;
  }
}

function guardarAtajoActivo(activo: boolean): void {
  try {
    window.localStorage.setItem(CLAVE_ATAJO_AYUDA, activo ? "1" : "0");
  } catch {
    // Sin almacenamiento disponible (SSR o navegación restringida).
  }
}

export type PropsAyudaDrawer<Rol extends string = string> = {
  /** Catálogo completo de artículos de ayuda de la aplicación. */
  articulos: readonly ArticuloAyuda<Rol>[];
  /** Ruta actual de la aplicación (p. ej. `useLocation().pathname`). */
  rutaActual: string;
  /** Rol activo de la persona, si la aplicación filtra contenido por perfil. */
  rol?: Rol;
  /** Nombre legible de la pantalla actual. */
  etiquetaPantalla?: string;
  /** Nombre legible del perfil actual. */
  etiquetaRol?: string;
  /** Ruta del Centro de Ayuda completo. Por defecto `"/ayuda"`. */
  rutaCentroAyuda?: string;
  /** Adaptador de enlace del enrutador de la aplicación; por defecto `<a href>`. */
  enlace?: Enlace;
};

/** Calcula la coordenada `top` del panel a partir del borde inferior real de `<header>`. */
export function calcularTechoPanel(boton: HTMLElement | null): number | undefined {
  const cabecera = boton?.closest("header");
  if (!cabecera) return undefined;
  const { bottom } = cabecera.getBoundingClientRect();
  return Math.max(0, Math.ceil(bottom));
}

/** Botón de cabecera y panel deslizable de ayuda contextual para la pantalla actual. */
export function AyudaDrawer<Rol extends string = string>({
  articulos,
  rutaActual,
  rol,
  etiquetaPantalla,
  etiquetaRol,
  rutaCentroAyuda = "/ayuda",
  enlace = enlaceHtml,
}: PropsAyudaDrawer<Rol>) {
  const [abierto, setAbierto] = useState(false);
  const [atajoActivo, setAtajoActivo] = useState<boolean>(leerAtajoActivo);
  const [activoId, setActivoId] = useState<string | null>(null);
  const [fallidas, setFallidas] = useState<ReadonlySet<string>>(() => new Set());
  const [techo, setTecho] = useState<number | undefined>(undefined);
  const contenedor = useRef<HTMLDivElement>(null);
  const botonAbrir = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  const alCambiarAtajo = (activo: boolean) => {
    setAtajoActivo(activo);
    guardarAtajoActivo(activo);
  };

  // Cierra el panel; si el foco estaba dentro, lo devuelve al botón que lo abrió antes de que el panel desaparezca.
  const cerrar = useCallback(() => {
    if (panel.current?.contains(document.activeElement)) botonAbrir.current?.focus();
    setAbierto(false);
  }, []);

  const marcarFallida = (src: string) => {
    setFallidas((actual) => {
      if (actual.has(src)) return actual;
      const siguiente = new Set(actual);
      siguiente.add(src);
      return siguiente;
    });
  };

  const { visibles, esRespaldo } = useMemo(() => {
    const contextuales = articulosContextuales(articulos, rutaActual, rol);
    if (contextuales.length > 0) {
      return { visibles: contextuales, esRespaldo: false };
    }
    const respaldo = filtrarPorRol(articulos, rol).filter((a) => a.categoria === "primeros-pasos");
    return { visibles: respaldo, esRespaldo: true };
  }, [articulos, rutaActual, rol]);

  useEffect(() => {
    setActivoId(visibles[0]?.id ?? null);
  }, [visibles]);

  // Cierra el panel si cambia la pantalla (por ejemplo al pulsar "Abrir Centro de Ayuda completo").
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo interesa reaccionar al cambio de ruta.
  useEffect(() => {
    setAbierto(false);
  }, [rutaActual]);

  // Atajo "?" fuera de campos editables para abrir/cerrar; Escape cierra el panel abierto.
  // Con un diálogo modal abierto no se hace nada: Escape es del diálogo.
  useEffect(() => {
    const alPulsar = (evento: KeyboardEvent) => {
      const accion = accionTecladoAyuda({
        tecla: evento.key,
        ctrl: evento.ctrlKey,
        meta: evento.metaKey,
        alt: evento.altKey,
        abierto,
        campoEditable: esElementoEditable(document.activeElement),
        modalAbierto: hayDialogoModalAbierto(document),
        atajoActivo,
      });
      if (accion === null) return;
      if (accion === "cerrar") {
        cerrar();
        return;
      }
      evento.preventDefault();
      if (abierto) cerrar();
      else setAbierto(true);
    };
    document.addEventListener("keydown", alPulsar);
    return () => document.removeEventListener("keydown", alPulsar);
  }, [abierto, atajoActivo, cerrar]);

  useEffect(() => {
    if (!abierto) return;
    const alHacerClic = (evento: MouseEvent) => {
      if (!contenedor.current?.contains(evento.target as Node)) setAbierto(false);
    };
    document.addEventListener("mousedown", alHacerClic);
    return () => document.removeEventListener("mousedown", alHacerClic);
  }, [abierto]);

  // Antes de pintar: si no, al reabrirlo se ve un instante donde estaba la vez anterior.
  useLayoutEffect(() => {
    if (!abierto) return;
    const actualizar = () => setTecho(calcularTechoPanel(botonAbrir.current));
    actualizar();
    window.addEventListener("resize", actualizar);
    window.addEventListener("scroll", actualizar, { passive: true });
    const cabecera = botonAbrir.current?.closest("header");
    const observador =
      typeof ResizeObserver !== "undefined" && cabecera ? new ResizeObserver(actualizar) : null;
    if (cabecera) observador?.observe(cabecera);
    return () => {
      window.removeEventListener("resize", actualizar);
      window.removeEventListener("scroll", actualizar);
      observador?.disconnect();
    };
  }, [abierto]);

  return (
    <div className="ayuda-wrap" ref={contenedor}>
      <button
        className="iconbtn"
        ref={botonAbrir}
        type="button"
        aria-expanded={abierto}
        aria-controls="panel-ayuda-contextual"
        onClick={() => setAbierto((actual) => !actual)}
        title={atajoActivo ? "Ayuda de esta pantalla (?)" : "Ayuda de esta pantalla"}
      >
        <Trazo d={TRAZOS_COMUNES.help} />
        <span className="sr">Ayuda de esta pantalla</span>
      </button>
      {abierto && (
        <aside
          ref={panel}
          className="ayuda-drawer"
          id="panel-ayuda-contextual"
          aria-label="Ayuda de esta pantalla"
          style={techo !== undefined ? { top: `${techo}px` } : undefined}
        >
          <div className="ayuda-drawer-cab">
            <div>
              <h2>Ayuda de esta pantalla</h2>
              {(etiquetaPantalla || etiquetaRol) && (
                <p className="ayuda-drawer-meta">
                  {etiquetaPantalla}
                  {etiquetaPantalla && etiquetaRol ? " · " : ""}
                  {etiquetaRol}
                </p>
              )}
            </div>
            <button
              className="ayuda-cerrar"
              type="button"
              onClick={cerrar}
              title="Cerrar ayuda (Escape)"
            >
              <Trazo d={TRAZOS_COMUNES.x} tam="sm" />
              <span className="sr">Cerrar ayuda</span>
            </button>
          </div>

          <div className="ayuda-drawer-cuerpo">
            {esRespaldo && <p className="ayuda-respaldo">{TEXTO_SIN_GUIAS_PANTALLA}</p>}
            {visibles.length === 0 ? (
              <p className="ayuda-respaldo">No hay guías disponibles para este perfil.</p>
            ) : (
              <ul className="ayuda-drawer-lista">
                {visibles.map((articulo) => {
                  const expandido = activoId === articulo.id;
                  const capturasVisibles = (articulo.capturas ?? []).filter(
                    (c) => !fallidas.has(c.src),
                  );
                  return (
                    <li key={articulo.id} className="ayuda-drawer-item">
                      <button
                        className="ayuda-drawer-toggle"
                        type="button"
                        aria-expanded={expandido}
                        onClick={() =>
                          setActivoId((actual) => (actual === articulo.id ? null : articulo.id))
                        }
                      >
                        <span className="ayuda-drawer-titulo">
                          <span className="badge b-gry">
                            {ETIQUETAS_CATEGORIA[articulo.categoria]}
                          </span>
                          <strong>{articulo.titulo}</strong>
                        </span>
                        <Trazo d={TRAZOS_COMUNES.down} tam="sm" />
                      </button>
                      {expandido && (
                        <div className="ayuda-drawer-detalle">
                          <p className="ayuda-resumen">{articulo.resumen}</p>
                          {articulo.pasos && articulo.pasos.length > 0 && (
                            <ol className="ayuda-pasos">
                              {articulo.pasos.map((paso) => (
                                <li key={paso}>{paso}</li>
                              ))}
                            </ol>
                          )}
                          {articulo.contenido.map((parrafo) => (
                            <p key={parrafo} className="ayuda-parrafo">
                              {parrafo}
                            </p>
                          ))}
                          {capturasVisibles.length > 0 && (
                            <div className="ayuda-capturas">
                              {capturasVisibles.map((captura) => (
                                <figure key={captura.src} className="ayuda-captura">
                                  <img
                                    src={captura.src}
                                    alt={captura.alt}
                                    loading="lazy"
                                    onError={() => marcarFallida(captura.src)}
                                  />
                                  <figcaption>{captura.pie}</figcaption>
                                </figure>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="ayuda-drawer-pie">
            <label className="ayuda-atajo">
              <input
                type="checkbox"
                checked={atajoActivo}
                onChange={(evento) => alCambiarAtajo(evento.target.checked)}
              />
              <span>Activar atajo de teclado «?»</span>
            </label>
            {enlace({
              destino: rutaCentroAyuda,
              className: "ayuda-enlace-centro",
              children: (
                <>
                  <span>Abrir Centro de Ayuda completo</span>
                  <Trazo d={TRAZOS_COMUNES.arrow} tam="sm" />
                </>
              ),
            })}
          </div>
        </aside>
      )}
    </div>
  );
}
