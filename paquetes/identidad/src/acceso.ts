import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ResolverIdentidad } from "./puerto.js";

export const METODOS_SEGUROS = new Set(["GET", "HEAD", "OPTIONS"]);

export const rutaDe = (request: FastifyRequest) => request.url.split("?")[0] ?? request.url;

/** ¿Va a la API? Se decide sobre la ruta decodificada, como la enruta Fastify. */
export const esApi = (request: FastifyRequest) => {
  let ruta = rutaDe(request);
  try {
    ruta = decodeURIComponent(ruta);
  } catch {
    // Ruta mal codificada: se trata como API para no saltarse el control.
    return true;
  }
  return ruta === "/api" || ruta.startsWith("/api/");
};

const RUTAS_PUBLICAS = ["/api/healthz"];

/**
 * Resuelve la identidad con el puerto y exige sesión en toda ruta de `/api` salvo healthz y las
 * públicas del proveedor (el login). Los estáticos y la SPA (lecturas fuera de `/api`) no tocan la
 * BD; cualquier escritura sí resuelve la identidad, para que el control de suplantación la vea.
 * Debe registrarse antes que cualquier otro hook que lea `request.identidad`.
 *
 * `alResolver` se llama justo tras resolver la identidad (con o sin ella), para que la aplicación
 * haga lo suyo, por ejemplo fijar el usuario del registro.
 */
export function registrarAcceso(
  app: FastifyInstance,
  resolverIdentidad: ResolverIdentidad,
  rutasPublicasProveedor: readonly string[],
  opciones?: { alResolver?: (request: FastifyRequest) => void },
): void {
  const publicas = new Set([...RUTAS_PUBLICAS, ...rutasPublicasProveedor]);
  app.decorateRequest("identidad", null);

  app.addHook("onRequest", async (request, reply) => {
    const api = esApi(request);
    if (!api && METODOS_SEGUROS.has(request.method)) return;
    request.identidad = await resolverIdentidad(request);
    opciones?.alResolver?.(request);
    // Se decide por la ruta que Fastify ha enrutado, no por el texto de la URL: una ruta sin
    // enrutar (404) o con otra forma de escribirse nunca queda pública.
    if (api && !request.identidad && !publicas.has(request.routeOptions.url ?? "")) {
      return reply.code(401).send({ error: "Sesión no iniciada." });
    }
  });
}
