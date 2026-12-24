import { existsSync } from "node:fs";
import { join } from "node:path";
import { exigirEscrituraPermitida, registrarAcceso } from "@dys/identidad";
import {
  createFastifyLogger,
  createLogger,
  registerObservability,
  type StructuredLogger,
  setTraceUser,
} from "@dys/registro";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, LogController } from "fastify";
import type { Health } from "../shared/health.js";
import type { Config } from "./config.js";
import { crearResolverIdentidad } from "./identidad.js";
import { userContextFromIdentity } from "./logging-identidad.js";
import { exigirMismoOrigen } from "./origen.js";
import { registrarMe } from "./rutas-me.js";

export type AppOptions = {
  /** Directorio con la web compilada. Si se omite, no se sirve. */
  webRoot?: string;
  /** Registro estructurado; por defecto, uno de producción (apagado con NODE_ENV=test). */
  logger?: StructuredLogger;
};

export async function buildApp(
  config: Config,
  { webRoot, logger }: AppOptions = {},
): Promise<FastifyInstance> {
  const observability =
    logger ??
    createLogger({
      serviceName: "servicios-comunes",
      environment: config.nodeEnv === "production" ? "pro" : config.nodeEnv,
      version: config.commit,
      level: "INFO",
      enabled: config.nodeEnv !== "test",
    });

  // Falla aquí, antes de abrir ningún puerto, si falta el JWKS fuera de development y test.
  const resolverIdentidad = crearResolverIdentidad(config, (nota) =>
    observability.warn("identidad.pase", `Pase rechazado: ${nota.motivo}`),
  );

  const app = Fastify({
    // `request.log` / `app.log` van al logger estructurado; `request.start`/`request.end` ya los
    // emite `registerObservability`, así que se apaga el registro de peticiones propio de Fastify.
    loggerInstance: createFastifyLogger(observability),
    logController: new LogController({ disableRequestLogging: true }),
  });

  registerObservability(app, observability, {
    userFromRequest: (request) =>
      request.identidad ? userContextFromIdentity(request.identidad) : undefined,
  });

  app.addHook("onRequest", exigirMismoOrigen);

  // El acceso va antes que cualquier ruta: sus hooks solo alcanzan lo registrado después.
  registrarAcceso(app, resolverIdentidad, [], {
    alResolver: (request) => setTraceUser(userContextFromIdentity(request.identidad)),
  });
  app.addHook("onRequest", exigirEscrituraPermitida);

  app.get("/api/healthz", async (): Promise<Health> => ({ status: "ok", commit: config.commit }));
  registrarMe(app, config.aplicaciones);

  if (webRoot && existsSync(join(webRoot, "index.html"))) {
    await app.register(fastifyStatic, { root: webRoot });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === "GET" && !request.url.startsWith("/api/")) {
        return reply.sendFile("index.html");
      }
      return reply.code(404).send({ error: "Not Found" });
    });
  }

  return app;
}
