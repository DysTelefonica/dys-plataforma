/*
 * Lógica pura del combo «añadir al elegir» de la pestaña Entidades de la ficha. El Access añade la fila en el
 * `AfterUpdate` del combo (`PECALES_AfterUpdate`, `RACs_AfterUpdate`, `CPVs_AfterUpdate`, `Comerciales_AfterUpdate` y
 * `LugaresEjecucion_AfterUpdate`, Form_FormExpedienteEntidades.cls:1290-1315 y 2018-2027): al CONFIRMAR el valor, no al
 * recorrer la lista. Un `<select>` nativo no sirve (WCAG 3.2.2): con la lista cerrada, las flechas cambian el valor y
 * lanzan `change` en cada pulsación, y quien navega con teclado añadiría una fila por flecha. Por eso el combo es un
 * `combobox` ARIA de lista filtrable (patrón APG «list autocomplete») y solo `Intro` o un clic eligen.
 */

export type OpcionCombo = { id: number; texto: string };

export type EstadoCombo = {
  abierto: boolean;
  /** Índice de la opción activa (resaltada, no elegida) dentro de las filtradas; -1 = ninguna. */
  activa: number;
};

const sinTildes = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Las opciones cuyo texto contiene lo escrito, sin distinguir mayúsculas ni tildes; sin texto, todas. */
export function filtrarOpciones<T extends { texto: string }>(opciones: T[], texto: string): T[] {
  const buscado = sinTildes(texto.trim());
  if (buscado === "") return opciones;
  return opciones.filter((o) => sinTildes(o.texto).includes(buscado));
}

export type ResultadoTecla = {
  estado: EstadoCombo;
  /** Índice (entre las filtradas) de la opción elegida por esta pulsación, si la hay. */
  elegir: number | null;
  /** La pulsación es del combo: hay que impedir su efecto por defecto (mover el cursor, enviar, etc.). */
  consumida: boolean;
};

const CERRADO: EstadoCombo = { abierto: false, activa: -1 };

/**
 * Qué hace una tecla en el combo con `total` opciones filtradas. Las flechas solo mueven la opción activa;
 * únicamente `Intro` elige (la opción activa o, si no hay ninguna y solo queda una coincidencia, esa).
 * `Escape` y `Tab` cierran la lista sin elegir.
 */
export function pulsar(estado: EstadoCombo, tecla: string, total: number): ResultadoTecla {
  const sin = (e: EstadoCombo, consumida: boolean): ResultadoTecla => ({
    estado: e,
    elegir: null,
    consumida,
  });
  switch (tecla) {
    case "ArrowDown":
      if (total === 0) return sin(estado, true);
      return sin(
        { abierto: true, activa: estado.abierto ? Math.min(estado.activa + 1, total - 1) : 0 },
        true,
      );
    case "ArrowUp":
      if (total === 0) return sin(estado, true);
      return sin(
        { abierto: true, activa: estado.abierto ? Math.max(estado.activa - 1, 0) : total - 1 },
        true,
      );
    case "Enter": {
      if (!estado.abierto) return sin(estado, false);
      const elegida = estado.activa >= 0 ? estado.activa : total === 1 ? 0 : -1;
      if (elegida < 0 || elegida >= total) return sin(estado, true);
      return { estado: CERRADO, elegir: elegida, consumida: true };
    }
    case "Escape":
      return estado.abierto ? sin(CERRADO, true) : sin(estado, false);
    case "Tab":
      return sin(CERRADO, false);
    default:
      return sin(estado, false);
  }
}

export type FamiliaCombo = "pecal" | "cpvs" | "lugares" | "comerciales" | "racs";

/**
 * Si la fila elegida en el combo ya está enlazada al expediente (L14 de odd/tasks/fase3-catalogos.md): el endpoint de
 * enlace es idempotente (204 sin escribir), así que la web lo sabe antes de llamarlo con las filas que ya trae la ficha (`catalogoId`, no el id del enlace)
 * y avisa «ya estaba añadida» en lugar de «añadida», sin llamar.
 */
export function yaEstabaAnadida(
  detalle: Record<FamiliaCombo, { catalogoId: number }[]>,
  familia: FamiliaCombo,
  idCatalogo: number,
): boolean {
  return detalle[familia].some((fila) => fila.catalogoId === idCatalogo);
}
