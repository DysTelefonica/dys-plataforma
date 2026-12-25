import { PASOS, type Via } from "../shared/pasos";
import { type Columna, ETIQUETA_COLUMNA } from "../shared/tablero";

/** Un campo que pide un paso del tablero. */
export type Campo = "fecha" | "motivo" | "issue" | "repositorio";

export type PasoUi = { a: Columna; campos: readonly Campo[] };

/** Lo que pide cada vía a quien mueve la tarjeta. «Para prueba» no se mueve: se envía la ficha. */
const CAMPOS: Record<Exclude<Via, "ficha">, readonly Campo[]> = {
  planificar: ["fecha", "motivo"],
  descartar: ["motivo"],
  issue: ["issue", "repositorio"],
  mover: [],
};

/*
 * Los pasos que el diálogo «Mover a…» ofrece desde cada columna: los de la tabla compartida con el servidor
 * (`shared/pasos`), que es quien valida de verdad; esto solo evita ofrecer lo imposible. «Para prueba» no se
 * mueve: se aprueba o se rechaza enviando la ficha.
 */
export const pasosDesde = (columna: Columna): readonly PasoUi[] =>
  PASOS.flatMap((p) =>
    p.via !== "ficha" && p.de === columna ? [{ a: p.a, campos: CAMPOS[p.via] }] : [],
  );

/** Las columnas que ya no admiten movimientos ni «Mover a…». */
export const esColumnaFinal = (columna: Columna): boolean =>
  columna === "aprobada" || columna === "descartada";

export type ExplicacionDestino = { permitido: true } | { permitido: false; mensaje: string };

/** Si se puede soltar una tarjeta de `de` en `a` (arrastrar abre el mismo diálogo que el botón). */
export function explicarDestino(de: Columna, a: Columna): ExplicacionDestino {
  if (de === a) return { permitido: false, mensaje: "La tarea ya está en esa columna." };
  if (pasosDesde(de).some((p) => p.a === a)) return { permitido: true };
  if (de === "prueba" && (a === "aprobada" || a === "rechazada")) {
    return {
      permitido: false,
      mensaje: "Para aprobar o rechazar hay que enviar la ficha de prueba; no se puede arrastrar.",
    };
  }
  const base = `No se puede pasar de «${ETIQUETA_COLUMNA[de]}» a «${ETIQUETA_COLUMNA[a]}».`;
  const destinos = pasosDesde(de).map((p) => `«${ETIQUETA_COLUMNA[p.a]}»`);
  return {
    permitido: false,
    mensaje: destinos.length
      ? `${base} Desde aquí solo a ${destinos.join(" o ")}.`
      : `${base} Esta tarea ya no admite movimientos.`,
  };
}
