import { existsSync } from "node:fs";
import { join } from "node:path";
import { adaptadorAnexosFs, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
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
import type { Kysely } from "kysely";
import type { Health } from "../shared/health.js";
import type { Config } from "./config.js";
import { createDb, type Database } from "./db.js";
import { responderError } from "./errores.js";
import { crearResolverIdentidad } from "./identidad.js";
import { userContextFromIdentity } from "./logging-identidad.js";
import { exigirMismoOrigen } from "./origen.js";
import { registrarMe } from "./rutas-me.js";
import { RUTA_FICHA, registrarTablero } from "./rutas-tareas.js";
import { CUERPO_GRANDE } from "./tablero.js";
import { type LeerVersion, leerVersionHealthz } from "./version.js";

export const SIN_FICHA_SUPLANTANDO =
  "La ficha de prueba no se puede enviar durante una suplantación.";

export type AppOptions = {
  /** Directorio con la web compilada. Si se omite, no se sirve. */
  webRoot?: string;
  /** Registro estructurado; por defecto, uno de producción (apagado con NODE_ENV=test). */
  logger?: StructuredLogger;
  /** Base de datos; por defecto, una conexión nueva a `DATABASE_URL` que se cierra con la aplicación. */
  db?: Kysely<Database>;
  /** Reloj; por defecto, el del sistema. */
  ahora?: () => Date;
  /** Cómo se lee la versión desplegada de una aplicación; por defecto, su healthz (3 s). */
  leerVersion?: LeerVersion;
  /** Almacén de pantallazos; por defecto, la carpeta `ALMACEN_DIR`. */
  almacen?: PuertoAlmacenAnexos;
};

export async function buildApp(
  config: Config,
  { webRoot, logger, db, ahora, leerVersion, almacen }: AppOptions = {},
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
  const resolverPersonas = crearResolverIdentidad(config, (nota) =>
    nota.claimsDesconocidos
      ? // Un pase aceptado con campos que esta aplicación aún no conoce: se anotan sus nombres, nunca sus valores.
        observability.warn("identidad.pase", "Pase con claims desconocidos", {
          details: { claims: [...nota.claimsDesconocidos] },
        })
      : observability.warn("identidad.pase", `Pase rechazado: ${nota.motivo}`),
  );

  const app = Fastify({
    // `request.log` / `app.log` van al logger estructurado; `request.start`/`request.end` ya los
    // emite `registerObservability`, así que se apaga el registro de peticiones propio de Fastify.
    loggerInstance: createFastifyLogger(observability),
    logController: new LogController({ disableRequestLogging: true }),
    // Con una puerta delante, `request.ip` es la del cliente solo si se confía en ella (TRUST_PROXY).
    trustProxy:
      typeof config.trustProxy === "number"
        ? (_direccion, salto) => salto < (config.trustProxy as number)
        : config.trustProxy,
  });

  // Fuera del tablero un cuerpo demasiado grande también es 413 y sin detalles de Fastify.
  app.setErrorHandler((error, _request, reply) => {
    if ((error as { code?: string }).code === "FST_ERR_CTP_BODY_TOO_LARGE") {
      return reply.code(413).send({ error: CUERPO_GRANDE });
    }
    return responderError(error, reply);
  });

  registerObservability(app, observability, {
    userFromRequest: (request) =>
      request.identidad ? userContextFromIdentity(request.identidad) : undefined,
  });

  const baseDatos = db ?? createDb(config.databaseUrl, observability);
  if (!db) app.addHook("onClose", async () => baseDatos.destroy());
  const reloj = ahora ?? (() => new Date());

  // El acceso va antes que cualquier ruta: sus hooks solo alcanzan lo registrado después.
  registrarAcceso(app, resolverPersonas, [], {
    alResolver: (request) => setTraceUser(userContextFromIdentity(request.identidad)),
  });
  app.addHook("onRequest", exigirMismoOrigen);
  app.addHook("onRequest", async (request, reply) => {
    // La ficha de prueba es 403 con cualquier suplantación, también en «actuar» sin confirmar.
    if (request.identidad?.suplantacion && request.routeOptions.url === RUTA_FICHA) {
      return reply.code(403).send({ error: SIN_FICHA_SUPLANTANDO });
    }
    return exigirEscrituraPermitida(request, reply);
  });

  app.get("/api/healthz", async (): Promise<Health> => ({ status: "ok", commit: config.commit }));
  registrarMe(app, config.aplicaciones, config.datosRealesPermitidos);

  await registrarTablero({
    app,
    db: baseDatos,
    aplicaciones: config.aplicaciones,
    ahora: reloj,
    leerVersion: leerVersion ?? leerVersionHealthz,
    almacen: almacen ?? (config.almacenDir ? adaptadorAnexosFs(config.almacenDir) : undefined),
  });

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
