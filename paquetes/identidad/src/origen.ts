import type { FastifyReply, FastifyRequest } from "fastify";
import { METODOS_SEGUROS } from "./acceso.js";

/**
 * Si la petición llegó a la puerta por https. `request.protocol` solo lo sabe con `trustProxy`; las aplicaciones sin él
 * siempre ven http. La puerta fija `X-Forwarded-Proto` en cada petición y un navegador no puede añadir esa cabecera a una
 * escritura de otro sitio sin permiso previo, así que se lee aunque no se confíe en el proxy: aquí solo sirve para
 * rechazar, nunca para aceptar algo que antes se rechazaba.
 */
function llegoPorHttps(request: FastifyRequest): boolean {
  if (request.protocol === "https") return true;
  const reenviado = request.headers["x-forwarded-proto"];
  const primero = (Array.isArray(reenviado) ? reenviado[0] : reenviado)?.split(",")[0];
  return primero?.trim().toLowerCase() === "https";
}

/**
 * El Origin es el host de la petición y su esquema cuenta: si la petición llegó por https, un Origin http es una
 * bajada de esquema. Sin saberlo (aplicación sin `trustProxy` y sin puerta delante) se aceptan http y https.
 */
function mismoOrigen(origen: string, request: FastifyRequest): boolean {
  try {
    const url = new URL(origen);
    const esquemas = llegoPorHttps(request) ? ["https:"] : ["http:", "https:"];
    return esquemas.includes(url.protocol) && url.host === request.host.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Hook `onRequest` contra escrituras lanzadas desde otra web con la sesión de la persona. No usa cookies: la
 * puerta no las pasa a las aplicaciones. Manda `Sec-Fetch-Site`, que el navegador solo envía en contextos seguros;
 * si falta, `Origin` tiene que ser el host y el esquema de la petición. Sin ninguna de las dos se rechaza: no se sabe de dónde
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
      : origen !== undefined && mismoOrigen(origen, request);
  if (!propio) return reply.code(403).send({ error: "Petición rechazada: viene de otro sitio." });
}
