import { cuerpoErrorInterno } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { PaseNoAtendido } from "./identidad/lanzadera/index.js";

/**
 * Va antes que las rutas. Solo es un rechazo el error que trae su propio 4xx. De lo demás, el detalle va únicamente
 * al registro (`registerObservability`): el mensaje de PostgreSQL lleva valores de las filas.
 */
export function registrarErrores(app: FastifyInstance): void {
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof PaseNoAtendido) {
      return reply.code(error.statusCode).send({ error: error.message });
    }
    const estado =
      error instanceof Error ? (error as { statusCode?: number }).statusCode : undefined;
    if (estado !== undefined && estado >= 400 && estado < 500) {
      return reply.code(estado).send(error);
    }
    return reply.code(500).send(cuerpoErrorInterno(reply));
  });
}
