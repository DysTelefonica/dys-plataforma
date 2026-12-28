import { PASOS, type Via } from "../shared/pasos";
import { type Columna, ETIQUETA_COLUMNA, type ResultadoFicha } from "../shared/tablero";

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

export type ModoMover = "normal" | "libre";

/**
 * Qué se va a hacer con lo que hay escrito en «Mover a…»: el paso normal (con sus campos, que se validan) o el
 * movimiento libre de la administración. Es libre si el destino no tiene paso normal o si los campos del paso se han
 * dejado vacíos; con algo escrito es siempre el paso normal, de modo que un dato mal puesto es un error y no un
 * movimiento libre. De desarrollo a prueba, sin PR el paso normal no se puede dar.
 */
export function modoDeMover(
  paso: PasoUi | undefined,
  e: { fecha: string; motivo: string; numero: string; repositorio: string },
  numPrs: number,
): ModoMover {
  if (!paso) return "libre";
  const escrito = (t: string) => t.trim() !== "";
  if (paso.campos.includes("fecha")) return escrito(e.fecha) ? "normal" : "libre";
  if (paso.campos.includes("motivo")) return escrito(e.motivo) ? "normal" : "libre";
  if (paso.campos.includes("issue")) {
    return escrito(e.numero) || escrito(e.repositorio) ? "normal" : "libre";
  }
  return numPrs > 0 ? "normal" : "libre";
}

/**
 * Lo que le faltaría a la tarea para el paso normal, con los datos que ya se ven en pantalla. En desarrollo y en prueba
 * la ronda está abierta; desde cualquier otra columna la ronda que se abre está vacía. La versión desplegada y la lista
 * definitiva las decide el servidor. `ultimaFicha`: el resultado de la ficha de la última ronda, `null` si no tiene.
 */
export function faltasAlMover(
  t: {
    columna: Columna;
    fechaPrevista: string | null;
    numIssues: number;
    numPrs: number;
    ultimaFicha: ResultadoFicha | null;
  },
  a: Columna,
): string[] {
  const abierta = t.columna === "desarrollo" || t.columna === "prueba";
  const faltas: string[] = [];
  if (a === "planificada" && !t.fechaPrevista) faltas.push("La fecha prevista.");
  if (a === "desarrollo" && !(abierta && t.numIssues > 0)) faltas.push("La issue de la ronda.");
  if (a === "prueba" && !(abierta && t.numPrs > 0)) faltas.push("Una PR en la ronda.");
  if (a === "aprobada" && t.ultimaFicha !== "aprobada") faltas.push("La ficha de prueba aprobada.");
  if (a === "rechazada" && t.ultimaFicha === null) faltas.push("La ficha de prueba.");
  return faltas;
}

/** Lo que se añade al aviso de «ya está en…» cuando el servidor dijo que faltaban `n` cosas. */
export const avisoDeFaltas = (n: number): string =>
  n > 0 ? ` Se ha movido sin ${n} ${n === 1 ? "dato" : "datos"} que pide el paso normal.` : "";
