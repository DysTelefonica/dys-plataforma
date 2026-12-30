import { esApi } from "@dys/identidad";
import type { FastifyInstance } from "fastify";
import type { Nivel, Orden } from "../shared/ordenes.js";
import type { TokenIdentidad } from "./identidad/puerto.js";

/*
 * Lo que un token personal puede hacer en Expedientes: sus ámbitos Y lo que puede la persona según su perfil.
 * Esto es la parte del token; la de la persona la deciden las rutas, como siempre. El ámbito de cada ruta sale
 * de la declaración de órdenes (`ordenes.ts`: método y ruta -> parte y nivel), no de una segunda lista.
 */

/** Cómo se llama esta aplicación en los ámbitos, que se escriben `expedientes.<parte>:<nivel>`. */
export const APLICACION_DE_AMBITOS = "expedientes";

export const ambitoDe = (parte: string, nivel: Nivel): string =>
  `${APLICACION_DE_AMBITOS}.${parte}:${nivel}`;

/** Si el token tiene el ámbito: `cambiar` incluye `leer`. */
export const tieneAmbito = (token: Pick<TokenIdentidad, "ambitos">, parte: string, nivel: Nivel) =>
  token.ambitos.includes(ambitoDe(parte, "cambiar")) ||
  (nivel === "leer" && token.ambitos.includes(ambitoDe(parte, "leer")));

/** Si un token puede pedir la orden: basta tener su ámbito. */
export const puedeConToken = (
  token: Pick<TokenIdentidad, "ambitos">,
  orden: Pick<Orden, "parte" | "nivel">,
): boolean => tieneAmbito(token, orden.parte, orden.nivel);

export const MENSAJE_SIN_ORDEN = "Esta operación no se puede hacer con un token.";

/** Lo que no necesita ningún ámbito: qué se puede hacer, quién es la persona y salud del servicio. */
export const LIBRES: ReadonlySet<string> = new Set([
  "GET /api/ordenes",
  "GET /api/me",
  "GET /api/healthz",
]);

/**
 * Con el pase de un token, en toda ruta de `/api`: sin orden declarada (incluidas escrituras, exportaciones y
 * rutas inexistentes), 403; sin el ámbito de su orden, 403 con `token_sin_ambito` y cuál falta. Va después del
 * acceso y antes de los límites de operación, de modo que una petición rechazada no consume cuota. Sin pase de
 * token no hace nada.
 */
export function registrarAmbitos(app: FastifyInstance, ordenes: readonly Orden[]): void {
  const porRuta = new Map<string, Orden>();
  for (const o of ordenes) {
    const clave = `${o.metodo} ${o.ruta}`;
    if (porRuta.has(clave)) {
      throw new Error(`Ruta duplicada en el catálogo de órdenes: ${clave}`);
    }
    porRuta.set(clave, o);
  }

  app.addHook("onRequest", async (request, reply) => {
    const token = request.identidad?.token;
    if (!token || !esApi(request)) return;
    // HEAD hace lo que su GET.
    const ruta = `${request.method === "HEAD" ? "GET" : request.method} ${request.routeOptions.url ?? ""}`;
    if (LIBRES.has(ruta)) return;

    const orden = porRuta.get(ruta);
    if (!orden) {
      app.observability.audit({
        action: "token.scope_denied",
        outcome: "failure",
        resource: { type: "personal_token", id: String(token.id) },
        message: "Token request rejected: operation not available for tokens",
        details: {
          id: token.id,
          route: ruta,
          code: "operacion_no_permitida",
        },
      });
      return reply.code(403).send({ error: MENSAJE_SIN_ORDEN });
    }

    if (!tieneAmbito(token, orden.parte, orden.nivel)) {
      const ambito = ambitoDe(orden.parte, orden.nivel);
      app.observability.audit({
        action: "token.scope_denied",
        outcome: "failure",
        resource: { type: "personal_token", id: String(token.id) },
        message: "Token request rejected: missing required scope",
        details: {
          id: token.id,
          route: ruta,
          code: "token_sin_ambito",
          scope: ambito,
        },
      });
      return reply.code(403).send({
        error: `El token no tiene el ámbito ${ambito}, que esta operación necesita.`,
        codigo: "token_sin_ambito",
        ambito,
      });
    }
  });
}
