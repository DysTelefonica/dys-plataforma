import { once } from "node:events";
import type { ServerResponse } from "node:http";
import type { FastifyInstance } from "fastify";

/**
 * Devuelve cómo cerrar la app sin cortar ninguna respuesta. Al cerrar, Node y Fastify destruyen las conexiones que creen
 * libres, y cuentan como libre la que ya tiene su respuesta terminada pero aún se la está enviando a un visitante lento.
 * Hay que llamarla antes de escuchar: solo conoce las peticiones que llegan después.
 */
export function prepararCierre(app: FastifyInstance): () => Promise<void> {
  const respuestas = new Set<ServerResponse>();
  app.server.on("request", (_peticion, respuesta) => {
    respuestas.add(respuesta);
    respuesta.once("close", () => respuestas.delete(respuesta));
  });

  return async () => {
    // Las que acaben a partir de ahora cierran solas su conexión, en vez de esperar otra petición.
    app.server.keepAliveTimeout = 1;
    const enviandose = () => [...respuestas].filter((r) => r.writableEnded && !r.writableFinished);
    for (let quedan = enviandose(); quedan.length > 0; quedan = enviandose()) {
      await Promise.all(quedan.map((r) => once(r, "close")));
    }
    await app.close();
  };
}
