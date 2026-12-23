import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyPluginAsync } from "fastify";
import type { Kysely } from "kysely";
import type { Health } from "../shared/health.js";
import { type Entorno, registrarAuth } from "./auth.js";
import type { Database } from "./db.js";
import type { ProveedorResumen } from "./resumen.js";
import { resumenSintetico } from "./resumen-sintetico.js";
import { registrarAvisos } from "./rutas-avisos.js";
import { registrarResumen } from "./rutas-resumen.js";
import { registrarSuplantacion } from "./rutas-suplantacion.js";
import { registrarControlSuplantacion } from "./suplantacion.js";

export type AppOptions = {
  commit: string;
  /** Conexión a la BD; la app la cierra al cerrarse. */
  db: Kysely<Database>;
  sessionSecret: string;
  /** Directorio con la SPA compilada. Si se omite, no se sirve. */
  webRoot?: string;
  resumen?: ProveedorResumen;
  ahora?: () => Date;
  /** Proxies de confianza para X-Forwarded-*; por defecto ninguno. */
  trustProxy?: boolean | number | string[];
  /** Por defecto, ninguna aplicación tiene versión web y no es un entorno de pruebas. */
  entorno?: Entorno;
  /** Plugins extra, registrados tras el control de suplantación. Hoy solo los usan las pruebas. */
  plugins?: FastifyPluginAsync[];
};

export async function buildApp({
  commit,
  db,
  sessionSecret,
  webRoot,
  resumen = resumenSintetico,
  ahora = () => new Date(),
  trustProxy = false,
  entorno = { aplicacionesWeb: new Map(), entornoPruebas: false },
  plugins = [],
}: AppOptions): Promise<FastifyInstance> {
  // Con un proxy de confianza (TRUST_PROXY), X-Forwarded-Proto decide si la cookie es Secure.
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test",
    trustProxy:
      typeof trustProxy === "number" ? (_direccion, salto) => salto < trustProxy : trustProxy,
  });
  app.addHook("onClose", async () => {
    await db.destroy();
  });

  await app.register(fastifyCookie, { secret: sessionSecret });

  // El control de suplantación va antes que cualquier ruta o plugin: sus hooks solo alcanzan lo registrado después.
  registrarControlSuplantacion(app, { db, ahora });

  app.get("/api/healthz", async (): Promise<Health> => ({ status: "ok", commit }));
  registrarAuth(app, { db, ahora }, entorno);
  registrarSuplantacion(app, { db, ahora });
  registrarAvisos(app, { db, ahora });
  registrarResumen(app, { db, ahora }, resumen);
  for (const plugin of plugins) await app.register(plugin);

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
