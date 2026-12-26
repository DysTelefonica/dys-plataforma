import { type Selectable, sql, type Transaction } from "kysely";
import type { Decision } from "../shared/catalogo.js";
import type { Database } from "./db.js";
import type { CatalogoRespuestasTable } from "./web-types.js";

/** Un comentario que cambia antes de este tiempo es el mismo que se sigue escribiendo: la pantalla guarda en cada pausa. */
const BORRADOR_MS = 60_000;

export type RespuestaGuardada = Selectable<CatalogoRespuestasTable>;

/**
 * Bloquea hasta el final de la transacción los cambios de una respuesta y devuelve la que hay. Quien llega después
 * espera y ve lo que dejó el anterior: así no se pierde lo que decía una respuesta por dos guardados a la vez.
 */
export async function respuestaParaCambiar(
  trx: Transaction<Database>,
  usuarioId: number,
  funcionId: string,
): Promise<RespuestaGuardada | undefined> {
  await sql`SELECT pg_advisory_xact_lock(${usuarioId}::int, hashtext(${funcionId}))`.execute(trx);
  return trx
    .selectFrom("expedientes.catalogo_respuestas")
    .selectAll()
    .where("usuario_id", "=", usuarioId)
    .where("funcion_id", "=", funcionId)
    .executeTakeFirst();
}

/**
 * Qué hacer con lo que había al guardar otra cosa encima: nada si es lo mismo (ni siquiera cambia la fecha, así se sabe
 * cuánto lleva sin cambiar), sustituirlo sin más si solo se sigue escribiendo el comentario, o conservarlo.
 */
export function alSustituir(
  anterior: RespuestaGuardada,
  decision: Decision | null,
  comentario: string,
  momento: Date,
): "igual" | "sustituir" | "conservar" {
  if (anterior.decision === decision && anterior.comentario === comentario) return "igual";
  const otraDecision = anterior.decision !== null && anterior.decision !== decision;
  const edad = momento.getTime() - anterior.actualizada_en.getTime();
  // Si el reloj ha retrocedido no se sabe cuánto lleva: se conserva.
  const borrador = edad >= 0 && edad < BORRADOR_MS;
  return otraDecision || !borrador ? "conservar" : "sustituir";
}

/** Lo que decía una respuesta antes de quitarla o cambiarla: solo se añade. */
export function conservar(
  trx: Transaction<Database>,
  { actualizada_en: respondida_en, ...respuesta }: RespuestaGuardada,
  momento: Date,
) {
  return trx
    .insertInto("expedientes.catalogo_respuestas_anteriores")
    .values({ ...respuesta, respondida_en, quitada_en: momento })
    .execute();
}
