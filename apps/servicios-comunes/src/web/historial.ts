import { ETIQUETA_COLUMNA, type Movimiento } from "../shared/tablero";

const col = (c: Movimiento["de"]) => (c ? `«${ETIQUETA_COLUMNA[c]}»` : "");

/**
 * Con qué lo hizo la persona, si fue con su asistente (un token): «mediante su asistente «PC de casa»». El nombre lo
 * escribió una persona: sale tal cual y quien lo pinta lo trata como texto, nunca como marcado. Sin asistente, nada.
 */
export const viaAsistente = (m: Movimiento): string | null =>
  m.asistente === undefined ? null : `mediante su asistente «${m.asistente}»`;

/** Una línea de historial en castellano. Los textos que escribió una persona van tal cual, como texto. */
export function describirMovimiento(m: Movimiento): string {
  const ronda = m.ronda === null ? "" : ` (ronda ${m.ronda})`;
  const detalle = m.texto ? ` ${m.texto}` : "";
  switch (m.tipo) {
    case "alta":
      return "Creó la tarea en «Propuestas».";
    case "planificar":
      return `Pasó a ${col(m.a)}.${detalle}`;
    case "descartar":
      return `Descartó la tarea. Motivo: ${m.texto}`;
    case "fechas":
      return `Cambió las fechas.${detalle}`;
    case "vincular":
      return `Vinculó ${m.texto}${ronda}.${m.a ? ` Pasó a ${col(m.a)}.` : ""}`;
    case "desvincular":
      return `Quitó ${m.texto}${ronda}.`;
    case "vincular_tarde":
      return `Añadió, con la ronda ${m.ronda ?? "?"} ya cerrada, ${m.texto}`;
    case "paso":
      return `Movió la tarea de ${col(m.de)} a ${col(m.a)}${ronda}.${detalle}`;
    case "ficha":
      return `Envió la ficha${ronda}: ${m.a === "aprobada" ? "aprobada" : "rechazada"}.`;
    case "personas":
      return `Cambió las personas.${detalle}`;
    case "comentario":
      return "Añadió un comentario.";
    case "retirar_pantallazo":
      return `Retiró un pantallazo de ${m.ronda === null ? "la propuesta" : `la ronda ${m.ronda}`}. ${m.texto}`;
    case "recolocar":
      return `La administración movió la tarea de ${col(m.de)} a ${col(m.a)}${ronda}.${detalle}`;
    case "editar":
      return `Editó la propuesta. Lo que había antes:\n${m.texto}`;
    case "pantallazo":
      return `Añadió un pantallazo${m.ronda === null ? " a la propuesta" : ` a la ronda ${m.ronda}`}.`;
  }
}
