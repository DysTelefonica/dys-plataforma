import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyPluginAsync, LogController } from "fastify";
import type { Kysely } from "kysely";
import type { Health } from "../shared/health.js";
import { registrarAcceso } from "./acceso.js";
import { registrarAlta } from "./alta.js";
import { registrarBusqueda } from "./busqueda.js";
import { registrarCambiarTipo } from "./cambiar-tipo.js";
import { registrarCatalogo } from "./catalogo.js";
import { registrarCombos } from "./catalogo-combos.js";
import type { Database } from "./db.js";
import { adaptadorSinDependencias } from "./dependencias-externas/mvp.js";
import type { PuertoDependenciasExternas } from "./dependencias-externas/puerto.js";
import { adaptadorColaMvp, type PuertoColaExportacionE2E, registrarE2E } from "./e2e.js";
import { registrarEliminar } from "./eliminar.js";
import { registrarEntidades } from "./entidades.js";
import { registrarEntidadesFicha } from "./entidades-ficha.js";
import { registrarExpedientes } from "./expedientes.js";
import { registrarExportacion } from "./exportar.js";
import { registrarFicha } from "./ficha.js";
import { registrarHitos } from "./hitos.js";
import { crearIdentidadProvisional } from "./identidad/provisional/index.js";
import {
  createFastifyLogger,
  createLogger,
  registerObservability,
  type StructuredLogger,
} from "./logging/index.js";
import { registrarModificados } from "./modificados.js";
import { registrarMostrarEstado } from "./mostrar-estado.js";
import { adaptadorAvisoMvp, type PuertoAvisoCambioE2E } from "./notificar-e2e.js";
import { registrarRegistrar } from "./registrar.js";
import { registrarMe } from "./rutas-me.js";
import { registrarSuministradores } from "./suministradores.js";
import { registrarTareas } from "./tareas.js";

export type AppOptions = {
  commit: string;
  /** Conexión a la BD; quien la crea la cierra. */
  db: Kysely<Database>;
  sessionSecret: string;
  /** Directorio con la SPA compilada. Si se omite, no se sirve. */
  webRoot?: string;
  ahora?: () => Date;
  /** Proxies de confianza para X-Forwarded-*; por defecto ninguno. */
  trustProxy?: boolean | number | string[];
  /** Plugins extra, registrados tras el control de acceso. Hoy solo los usan las pruebas. */
  plugins?: FastifyPluginAsync[];
  /**
   * Lo que otras aplicaciones tienen vinculado a un expediente (impide eliminarlo). Por defecto, el
   * adaptador del MVP, que responde «sin dependencias» y NO vale contra datos reales.
   */
  dependenciasExternas?: PuertoDependenciasExternas;
  /**
   * Cola de exportación E2E: donde Enlazar encola la familia. Por defecto, el adaptador del MVP, que
   * NO escribe en TbE2ECola y NO vale contra datos reales (requisito previo de la convivencia, #42).
   */
  colaExportacionE2E?: PuertoColaExportacionE2E;
  /**
   * Aviso de cambio a E2E tras registrar un expediente (`HashActual`). Por defecto, el adaptador del
   * MVP, que NO escribe `HashActual` ni encola nada y NO vale contra datos reales (requisito previo de
   * la convivencia, #42).
   */
  avisoCambioE2E?: PuertoAvisoCambioE2E;
  /** Structured ECS logger. Defaults to a standard instance disabled under NODE_ENV=test. */
  logger?: StructuredLogger;
};

export async function buildApp({
  commit,
  db,
  sessionSecret,
  webRoot,
  ahora = () => new Date(),
  trustProxy = false,
  plugins = [],
  dependenciasExternas = adaptadorSinDependencias,
  colaExportacionE2E = adaptadorColaMvp,
  avisoCambioE2E = adaptadorAvisoMvp,
  logger,
}: AppOptions): Promise<FastifyInstance> {
  const rawLevel = process.env.LOG_LEVEL?.trim().toUpperCase();
  const fallbackLevel =
    rawLevel === "DEBUG" ||
    rawLevel === "INFO" ||
    rawLevel === "WARN" ||
    rawLevel === "ERROR" ||
    rawLevel === "FATAL"
      ? rawLevel
      : "INFO";

  const observability =
    logger ??
    createLogger({
      serviceName: process.env.SERVICE_NAME ?? "expedientes-web",
      environment:
        process.env.SERVICE_ENV ?? (process.env.NODE_ENV === "production" ? "pro" : "dev"),
      version: commit,
      level: fallbackLevel,
      enabled: process.env.NODE_ENV !== "test",
    });

  // Con un proxy de confianza (TRUST_PROXY), X-Forwarded-Proto decide si la cookie es Secure.
  const app = Fastify({
    // `request.log` / `app.log` van al logger estructurado; `request.start`/`request.end` ya los
    // emite `registerObservability`, así que se apaga el registro de peticiones propio de Fastify.
    loggerInstance: createFastifyLogger(observability),
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy:
      typeof trustProxy === "number" ? (_direccion, salto) => salto < trustProxy : trustProxy,
  });

  registerObservability(app, observability);

  await app.register(fastifyCookie, { secret: sessionSecret });

  // El acceso va antes que cualquier ruta o plugin: sus hooks solo alcanzan lo registrado después.
  const identidad = crearIdentidadProvisional({ db, ahora });
  registrarAcceso(app, identidad.resolverIdentidad, identidad.rutasPublicas);

  app.get("/api/healthz", async (): Promise<Health> => ({ status: "ok", commit }));
  identidad.registrar(app);
  registrarMe(app, ahora);
  registrarMostrarEstado(app, db);
  registrarTareas(app, db, ahora);
  registrarExpedientes(app, db, ahora);
  registrarExportacion(app, db, ahora);
  registrarBusqueda(app, db, ahora);
  registrarFicha(app, db);
  registrarCombos(app, db);
  registrarRegistrar(app, db, ahora, avisoCambioE2E, dependenciasExternas);
  registrarAlta(app, db, ahora, avisoCambioE2E);
  registrarHitos(app, db, ahora, avisoCambioE2E);
  registrarModificados(app, db, ahora, avisoCambioE2E);
  registrarEntidadesFicha(app, db, ahora, avisoCambioE2E);
  registrarSuministradores(app, db, ahora);
  registrarCambiarTipo(app, db, ahora);
  registrarEliminar(app, db, dependenciasExternas);
  registrarE2E(app, db, ahora, colaExportacionE2E);
  registrarCatalogo(app, db, ahora);
  registrarEntidades(app, db);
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
