import type { FastifyReply, FastifyRequest } from "fastify";
import { METODOS_SEGUROS } from "./acceso.js";

function mismoHost(origen: string, host: string): boolean {
  try {
    return new URL(origen).host === host.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Hook `onRequest` contra escrituras lanzadas desde otra web con la sesión de la persona. No usa cookies: la
 * puerta no las pasa a las aplicaciones. Manda `Sec-Fetch-Site`, que el navegador solo envía en contextos seguros;
 * si falta, `Origin` tiene que ser el host de la petición. Sin ninguna de las dos se rechaza: no se sabe de dónde
 * viene.
 *
 * Va antes de `registrarAcceso` si resolver la identidad escribe algo: un rechazo no debe dejar rastro en la base.
 * Una aplicación que admita máquinas decide a qué peticiones no se lo aplica: un
 * Bearer ya validado no lo envía un navegador desde otra web.
 */
export async function exigirMismoOrigen(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | undefined> {
  if (METODOS_SEGUROS.has(request.method)) return;
  const sitio = request.headers["sec-fetch-site"];
  const origen = request.headers.origin;
  const propio =
    sitio !== undefined
      ? sitio === "same-origin"
      : origen !== undefined && mismoHost(origen, request.host);
  if (!propio) return reply.code(403).send({ error: "Petición rechazada: viene de otro sitio." });
}
