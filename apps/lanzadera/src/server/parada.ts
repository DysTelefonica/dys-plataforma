import type { FastifyInstance } from "fastify";

/** Docker corta el proceso a los 10 segundos de pedirle que pare: hay que acabar antes. */
const PLAZO_MS = 8_000;

/**
 * Al recibir la señal de parada deja de aceptar peticiones, termina las que están en curso, cierra la base (en el
 * `onClose` de la app) y sale con 0. Si no acaba en el plazo o el cierre falla, sale con 1. En un contenedor el
 * proceso es el 1 y, sin esto, la señal no haría nada.
 */
export function pararConSenales(app: FastifyInstance): void {
  let parando = false;
  const parar = async () => {
    if (parando) return;
    parando = true;
    setTimeout(() => {
      app.log.error("la parada no ha terminado a tiempo");
      process.exit(1);
    }, PLAZO_MS);
    // Fastify cierra las conexiones libres al empezar. Las que terminan después su petición quedarían abiertas, a la
    // espera de otra, y la parada no acabaría.
    setInterval(() => app.server.closeIdleConnections(), 100);
    try {
      await app.close();
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, "la parada ha fallado");
      process.exit(1);
    }
  };
  process.on("SIGTERM", parar);
  process.on("SIGINT", parar);
}
