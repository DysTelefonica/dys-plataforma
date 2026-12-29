import { cuerpoErrorInterno } from "@dys/registro";
import type { FastifyReply } from "fastify";

/**
 * Último recurso de los manejadores de errores. Un error de la petición (4xx) lleva un texto fijo; cualquier
 * otro es un 500 con texto fijo, porque el mensaje de PostgreSQL puede llevar valores. Al registro lo manda el
 * hook `onError` de `@dys/registro`.
 */
export function responderError(error: unknown, reply: FastifyReply) {
  const estado = (error as { statusCode?: number } | null)?.statusCode;
  if (estado !== undefined && estado >= 400 && estado < 500) {
    const codigo = (error as { code?: string }).code;
    const mensaje =
      codigo === "FST_ERR_CTP_INVALID_MEDIA_TYPE"
        ? "Tipo de contenido no admitido."
        : "Petición no válida.";
    return reply.code(estado).send({ error: mensaje });
  }
  return reply.code(500).send(cuerpoErrorInterno(reply));
}
