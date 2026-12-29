import { existsSync } from "node:fs";
import { join } from "node:path";
import { adaptadorAnexosFs, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import {
  esApi,
  exigirEscrituraPermitida,
  exigirMismoOrigen,
  registrarAcceso,
} from "@dys/identidad";
import {
  createFastifyLogger,
  createLogger,
  leerCuerpoRechazado,
  registerObservability,
  type StructuredLogger,
  setTraceUser,
  sinDirecciones,
} from "@dys/registro";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, LogController } from "fastify";
import type { Kysely } from "kysely";
import type { Health } from "../shared/health.js";
import { RUTA_TOKEN } from "../shared/maquinas.js";
import { registrarAmbitos } from "./ambitos.js";
import { cargarCatalogos } from "./catalogos.js";
import type { Config } from "./config.js";
import {
  esRutaConfirmacion,
  registrarConfirmaciones,
  SIN_CONFIRMACIONES_SUPLANTANDO,
} from "./confirmaciones.js";
import { createDb, type Database } from "./db.js";
import { registrarDescargas } from "./descargas.js";
import { responderError } from "./errores.js";
import { crearResolverIdentidad } from "./identidad.js";
import { userContextFromIdentity } from "./logging-identidad.js";
import { crearEntradaMaquina, type OpcionesMaquinas } from "./maquinas.js";
import { registrarOrdenes, TODAS_LAS_ORDENES } from "./ordenes.js";
import { registrarCatalogos } from "./rutas-catalogo.js";
import { registrarMe } from "./rutas-me.js";
import { aplicarRetirarPantallazo } from "./rutas-pantallazos.js";
import { aplicarFicha, aplicarRecolocar, RUTA_FICHA, registrarTablero } from "./rutas-tareas.js";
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
  /** Verificación del secreto y límites de la entrada de máquinas; por defecto, argon2 y los límites de producción. */
  maquinas?: OpcionesMaquinas;
  /** Carpeta de los catálogos de funciones; por defecto, `catalogo/`. */
  carpetaCatalogos?: string;
  /** Carpeta con `version.json` y `dys.cjs` para descargar; por defecto, `dist/cli`. Sin los ficheros, 404. */
  carpetaDescargas?: string;
};

export async function buildApp(
  config: Config,
  {
    webRoot,
    logger,
    db,
    ahora,
    leerVersion,
    almacen,
    maquinas,
    carpetaCatalogos,
    carpetaDescargas,
  }: AppOptions = {},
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

  // También falla aquí si un catálogo no es válido.
  const catalogos = cargarCatalogos(carpetaCatalogos);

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
    logController: sinDirecciones(new LogController({ disableRequestLogging: true })),
    // Con una puerta delante, `request.ip` es la del cliente solo si se confía en ella (TRUST_PROXY).
    trustProxy:
      typeof config.trustProxy === "number"
        ? (_direccion, salto) => salto < (config.trustProxy as number)
        : config.trustProxy,
  });

  const web = webRoot && existsSync(join(webRoot, "index.html")) ? webRoot : undefined;
  app.addHook("onRoute", ({ url, method }) => {
    if (url === "/api" || url.startsWith("/api/")) return;
    const metodos = [method].flat();
    const lectura = metodos.every((m) => m === "GET" || m === "HEAD");
    if (lectura && (url === "/descargas/*" || (web && url === "/*"))) return;
    throw new Error(`Ruta fuera de /api, sin control de acceso: ${metodos.join(",")} ${url}`);
  });

  // Fuera del tablero (el token, por ejemplo) un cuerpo demasiado grande también es 413 y sin detalles de Fastify.
  app.setErrorHandler((error, _request, reply) => {
    if ((error as { code?: string }).code === "FST_ERR_CTP_BODY_TOO_LARGE") {
      return reply.code(413).send({ error: CUERPO_GRANDE });
    }
    return responderError(error, reply);
  });
  leerCuerpoRechazado(app);

  registerObservability(app, observability, {
    userFromRequest: (request) =>
      request.identidad ? userContextFromIdentity(request.identidad) : undefined,
  });

  const baseDatos = db ?? createDb(config.databaseUrl, observability);
  if (!db) app.addHook("onClose", async () => baseDatos.destroy());
  const reloj = ahora ?? (() => new Date());
  const entradaMaquina = await crearEntradaMaquina(
    app,
    baseDatos,
    reloj,
    config.desarrolloJwtSecret,
    config.aplicaciones,
    maquinas,
  );

  // El acceso va antes que cualquier ruta: sus hooks solo alcanzan lo registrado después. El token se pide sin
  // pase; toda otra ruta de /api exige una persona o una máquina válida.
  registrarAcceso(app, entradaMaquina.resolver(resolverPersonas), [RUTA_TOKEN], {
    alResolver: (request) => setTraceUser(userContextFromIdentity(request.identidad)),
  });
  app.addHook("onRequest", entradaMaquina.guardia);
  // Un Bearer ya validado no lo envía un navegador desde otra web, y el token se pide con un secreto, sin sesión.
  // Tampoco el pase de un token verificado, mientras la petición no traiga cookie (la puerta rechaza un token con
  // sesión): con cookie, la regla de hoy. El origen solo se comprueba a las personas con su sesión.
  app.addHook("onRequest", async (request, reply) =>
    request.maquina ||
    (request.method === "POST" && request.routeOptions.url === RUTA_TOKEN) ||
    (request.identidad?.token && request.headers.cookie === undefined)
      ? undefined
      : exigirMismoOrigen(request, reply),
  );
  // Con el pase de un token: solo lo que su ámbito y su persona permiten, y antes de mirar ninguna tarea.
  registrarAmbitos(app, TODAS_LAS_ORDENES);
  app.addHook("onRequest", async (request, reply) => {
    // La ficha de prueba y las confirmaciones son 403 con cualquier suplantación, también en «actuar» sin confirmar.
    if (request.identidad?.suplantacion) {
      if (request.routeOptions.url === RUTA_FICHA) {
        return reply.code(403).send({ error: SIN_FICHA_SUPLANTANDO });
      }
      if (esRutaConfirmacion(request.routeOptions.url)) {
        return reply.code(403).send({ error: SIN_CONFIRMACIONES_SUPLANTANDO });
      }
    }
    return exigirEscrituraPermitida(request, reply);
  });

  app.get(
    "/api/healthz",
    async (): Promise<Health> => ({
      status: "ok",
      commit: config.commit,
      ...(config.despliegue ? { despliegue: config.despliegue } : {}),
    }),
  );
  registrarMe(app, config.aplicaciones, config.datosRealesPermitidos);
  registrarOrdenes(app, config.aplicaciones, [...catalogos.keys()]);
  entradaMaquina.registrarRutas();
  await registrarCatalogos(app, baseDatos, catalogos, reloj);

  const tablero = {
    app,
    db: baseDatos,
    aplicaciones: config.aplicaciones,
    ahora: reloj,
    leerVersion: leerVersion ?? leerVersionHealthz,
    almacen: almacen ?? (config.almacenDir ? adaptadorAnexosFs(config.almacenDir) : undefined),
  };
  await registrarTablero(tablero);
  registrarConfirmaciones(tablero, { aplicarRecolocar, aplicarFicha, aplicarRetirarPantallazo });

  // Público y sin sesión: no es de la API, así que el acceso de arriba no lo toca.
  registrarDescargas(app, carpetaDescargas);

  if (web) {
    await app.register(fastifyStatic, { root: web });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === "GET" && !esApi(request)) {
        return reply.sendFile("index.html");
      }
      return reply.code(404).send({ error: "Not Found" });
    });
  }

  return app;
}
