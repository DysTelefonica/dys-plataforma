import { existsSync } from "node:fs";
import { join } from "node:path";
import { esApi, exigirMismoOrigen } from "@dys/identidad";
import {
  createFastifyLogger,
  cuerpoErrorInterno,
  registerObservability,
  type StructuredLogger,
  sinDirecciones,
} from "@dys/registro";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyRequest, LogController } from "fastify";
import type { Health } from "../shared/health.js";
import type { Config } from "./config.js";

const RUTA_SALUD = "/api/healthz";
const PETICION_NO_VALIDA = "La petición no es válida.";
const CSP_HTML =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

export type AppOptions = {
  logger: StructuredLogger;
  /** Directory with the compiled web assets. If omitted or missing index.html, static serving is skipped. */
  webRoot?: string;
};

export async function buildApp(
  config: Config,
  { logger, webRoot }: AppOptions,
): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: createFastifyLogger(logger),
    logController: sinDirecciones(new LogController({ disableRequestLogging: true })),
  });

  const web = webRoot && existsSync(join(webRoot, "index.html")) ? webRoot : undefined;

  // Reject any route registered outside /api (except static GET/HEAD /*).
  app.addHook("onRoute", ({ url, method }) => {
    if (url === "/api" || url.startsWith("/api/")) return;
    const metodos = [method].flat();
    if (web && url === "/*" && metodos.every((m) => m === "GET" || m === "HEAD")) return;
    throw new Error(`Ruta fuera de /api, sin control de acceso: ${metodos.join(",")} ${url}`);
  });

  // Only explicit 4xx errors are client rejections; normalize Fastify FST_* messages to Spanish.
  app.setErrorHandler((error, _request, reply) => {
    const { statusCode, status, code, message } = (error instanceof Error ? error : {}) as {
      statusCode?: number;
      status?: number;
      code?: string;
      message?: string;
    };
    const estado = statusCode ?? status ?? 500;
    if (estado >= 400 && estado < 500) {
      const texto = code?.startsWith("FST_") ? PETICION_NO_VALIDA : message;
      return reply.code(estado).send({ statusCode: estado, error: texto, message: texto });
    }
    return reply.code(500).send(cuerpoErrorInterno(reply));
  });

  // Log only opaque identifiers; never names or emails.
  registerObservability(app, logger, {
    userFromRequest: ({ identidad }) => (identidad ? { id: identidad.usuarioId } : undefined),
  });

  // Defense-in-depth security headers.
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    if (esApi(request)) {
      reply.header("Cache-Control", "no-store");
    }
    const contentType = String(reply.getHeader("content-type") ?? "");
    if (contentType.includes("text/html")) {
      reply.header("Content-Security-Policy", CSP_HTML);
    }
    return payload;
  });

  app.addHook("onRequest", exigirMismoOrigen);

  app.get(
    RUTA_SALUD,
    async (): Promise<Health> => ({
      status: "ok",
      commit: config.commit,
      ...(config.despliegue ? { despliegue: config.despliegue } : {}),
    }),
  );

  if (web) {
    await app.register(fastifyStatic, { root: web });
    app.setNotFoundHandler((request, reply) =>
      request.method === "GET" && !esApi(request) && !esCapturaAyuda(request)
        ? reply.sendFile("index.html")
        : reply.code(404).send({ error: "Not Found" }),
    );
  }

  return app;
}

function esCapturaAyuda(request: FastifyRequest): boolean {
  const ruta = request.url.split("?", 1)[0] ?? "";
  return ruta === "/ayuda-capturas" || ruta.startsWith("/ayuda-capturas/");
}
