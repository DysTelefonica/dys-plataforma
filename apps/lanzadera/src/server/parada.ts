import { once } from "node:events";
import type { ServerResponse } from "node:http";
import type { FastifyInstance } from "fastify";

/** Docker corta el proceso a los 10 segundos de pedirle que pare: hay que acabar antes. */
const PLAZO_MS = 8_000;

/**
 * Devuelve cómo cerrar la app sin cortar ninguna respuesta. Al cerrar, Node y Fastify destruyen las conexiones que creen
 * libres, y cuentan como libre la que ya tiene su respuesta terminada pero aún se la está enviando a un visitante lento.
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

/**
 * Al recibir la señal de parada deja de aceptar peticiones, termina las que están en curso, cierra la base (en el
 * `onClose` de la app) y sale con 0. Si no acaba en el plazo o el cierre falla, sale con 1. En un contenedor el
 * proceso es el 1 y, sin esto, la señal no haría nada.
 */
export function pararConSenales(app: FastifyInstance): void {
  const cerrar = prepararCierre(app);
  let parando = false;
  const parar = async () => {
    if (parando) return;
    parando = true;
    setTimeout(() => {
      app.log.error("la parada no ha terminado a tiempo");
      process.exit(1);
    }, PLAZO_MS);
    try {
      await cerrar();
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, "la parada ha fallado");
      process.exit(1);
    }
  };
  process.on("SIGTERM", parar);
  process.on("SIGINT", parar);
}
