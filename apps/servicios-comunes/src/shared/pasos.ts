import type { Columna, ResultadoFicha } from "./tablero.js";

/*
 * Los únicos pasos entre columnas, una sola vez para quien los hace (el servidor) y quien los ofrece (la pantalla).
 * El servidor decide de verdad (cualquier otro paso es un 409); la pantalla solo deriva de aquí lo que ofrece.
 * El alta (→ `backlog`) no es un paso.
 */

export type Via = "planificar" | "descartar" | "issue" | "mover" | "ficha";

export type Paso = {
  via: Via;
  de: Columna;
  a: Columna;
  /** El permiso que exige: una acción de `reglas.ts` del servidor. */
  accion: "planificar" | "descartar" | "vincular" | "mover" | "enviarFicha";
};

export const PASOS: readonly Paso[] = [
  { via: "planificar", de: "backlog", a: "planificada", accion: "planificar" },
  { via: "descartar", de: "backlog", a: "descartada", accion: "descartar" },
  { via: "issue", de: "planificada", a: "desarrollo", accion: "vincular" },
  { via: "issue", de: "rechazada", a: "desarrollo", accion: "vincular" },
  { via: "mover", de: "desarrollo", a: "prueba", accion: "mover" },
  { via: "ficha", de: "prueba", a: "aprobada", accion: "enviarFicha" },
  { via: "ficha", de: "prueba", a: "rechazada", accion: "enviarFicha" },
];

export function buscarPaso(via: Via, de: Columna, a?: Columna | ResultadoFicha): Paso | undefined {
  return PASOS.find((p) => p.via === via && p.de === de && (a === undefined || p.a === a));
}
