import type { FastifyInstance } from "fastify";

/**
 * Al rechazar un cuerpo por su tamaño, Fastify pide cerrar la conexión y Node la corta sin leer lo que falta. El proxy
 * de delante puede ver el corte antes que la respuesta, y entonces la persona recibe un 502 en vez del 413. Sin ese
 * cierre, Node lee y descarta el resto. No se guarda nada, y el proxy de fuera limita cuánto puede llegar.
 */
export function leerCuerpoRechazado(app: FastifyInstance): void {
  app.addHook("onSend", async (_peticion, reply, cuerpo) => {
    if (reply.statusCode === 413) reply.removeHeader("connection");
    return cuerpo;
  });
}
