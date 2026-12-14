import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import type { Health } from "../shared/health.js";
import { registrarAuth } from "./auth.js";
import type { Database } from "./db.js";
import type { ProveedorResumen } from "./resumen.js";
import { resumenSintetico } from "./resumen-sintetico.js";
import { registrarResumen } from "./rutas-resumen.js";

export type AppOptions = {
  commit: string;
  /** Conexión a la BD; la app la cierra al cerrarse. */
  db: Kysely<Database>;
  sessionSecret: string;
  /** Directorio con la SPA compilada. Si se omite, no se sirve. */
  webRoot?: string;
  resumen?: ProveedorResumen;
  ahora?: () => Date;
};

export async function buildApp({
  commit,
  db,
  sessionSecret,
  webRoot,
  resumen = resumenSintetico,
  ahora = () => new Date(),
}: AppOptions): Promise<FastifyInstance> {
  // Detrás del proxy de la plataforma: X-Forwarded-Proto decide si la cookie es Secure.
  const app = Fastify({ logger: process.env.NODE_ENV !== "test", trustProxy: true });
  app.addHook("onClose", async () => {
    await db.destroy();
  });

  await app.register(fastifyCookie, { secret: sessionSecret });

  app.get("/api/healthz", async (): Promise<Health> => ({ status: "ok", commit }));
  registrarAuth(app, { db, ahora });
  registrarResumen(app, { db, ahora }, resumen);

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
