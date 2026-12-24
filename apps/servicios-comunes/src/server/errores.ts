import type { FastifyReply } from "fastify";

export const ERROR_INTERNO = "Se ha producido un error interno.";

/**
 * Último recurso de los manejadores de errores. Un error de la petición (4xx) se responde como venga; cualquier
 * otro es un 500 con texto fijo, porque el mensaje de PostgreSQL puede llevar valores. Al registro lo manda el
 * hook `onError` de `@dys/registro`.
 */
export function responderError(error: unknown, reply: FastifyReply) {
  const estado = (error as { statusCode?: number } | null)?.statusCode;
  if (estado !== undefined && estado >= 400 && estado < 500) return reply.send(error);
  return reply.code(500).send({ error: ERROR_INTERNO });
}
