import { existsSync } from "node:fs";
import { join } from "node:path";
import { esApi, exigirMismoOrigen, registrarAcceso } from "@dys/identidad";
import { createFastifyLogger, registerObservability, type StructuredLogger } from "@dys/registro";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, LogController } from "fastify";
import type { Health } from "../shared/health.js";
import type { Me } from "../shared/me.js";
import type { Config } from "./config.js";
import { crearResolverIdentidad } from "./identidad.js";

const RUTA_SALUD = "/api/healthz";
const SIN_ACCESO = "No tiene acceso a No Conformidades. Pídalo a quien administra la Lanzadera.";

export type AppOptions = {
  logger: StructuredLogger;
  /** Directorio con la web compilada. Si se omite o está vacío, no se sirve. */
  webRoot?: string;
};

export async function buildApp(
  config: Config,
  { logger, webRoot }: AppOptions,
): Promise<FastifyInstance> {
  // Falla aquí, antes de abrir ningún puerto, si las claves de la Lanzadera faltan o no valen.
  const resolverIdentidad = crearResolverIdentidad(config, (nota) =>
    logger.warn("auth.pase", "Lanzadera pass note", { details: nota }),
  );

  const app = Fastify({
    // `request.start`/`request.end` ya los emite `registerObservability`: se apaga el registro propio de Fastify.
    loggerInstance: createFastifyLogger(logger),
    logController: new LogController({ disableRequestLogging: true }),
  });

  // Solo el identificador: los nombres no se registran.
  registerObservability(app, logger, {
    userFromRequest: ({ identidad }) => (identidad ? { id: identidad.usuarioId } : undefined),
  });

  // El acceso va antes que cualquier ruta: sus hooks solo alcanzan lo registrado después.
  registrarAcceso(app, resolverIdentidad, []);
  app.addHook("onRequest", async (request, reply) => {
    if (!request.identidad || request.identidad.tieneAcceso) return;
    if (request.routeOptions.url === RUTA_SALUD) return;
    return reply.code(403).send({ error: SIN_ACCESO });
  });
  app.addHook("onRequest", exigirMismoOrigen);

  app.get(RUTA_SALUD, async (): Promise<Health> => ({ status: "ok", commit: config.commit }));
  app.get("/api/me", async ({ identidad }): Promise<Me> => {
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    return { nombre: identidad.nombre };
  });

  if (webRoot && existsSync(join(webRoot, "index.html"))) {
    await app.register(fastifyStatic, { root: webRoot });
    app.setNotFoundHandler((request, reply) =>
      request.method === "GET" && !esApi(request)
        ? reply.sendFile("index.html")
        : reply.code(404).send({ error: "Not Found" }),
    );
  }

  return app;
}
