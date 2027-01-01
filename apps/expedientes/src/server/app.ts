import { existsSync } from "node:fs";
import { join } from "node:path";
import { esApi, exigirMismoOrigen, registrarAcceso } from "@dys/identidad";
import {
  createFastifyLogger,
  createLogger,
  registerObservability,
  type StructuredLogger,
  setTraceUser,
  sinDirecciones,
} from "@dys/registro";
import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyPluginAsync, LogController } from "fastify";
import type { Kysely } from "kysely";
import type { Health } from "../shared/health.js";
import type { AlmacenAnexos } from "./almacen-anexos/index.js";
import { registrarAlta } from "./alta.js";
import { registrarAmbitos } from "./ambitos.js";
import { registrarAnexos } from "./anexos.js";
import { registrarBusqueda } from "./busqueda.js";
import { registrarBusquedaTecnica } from "./busqueda-tecnica.js";
import { registrarCambiarTipo } from "./cambiar-tipo.js";
import { registrarCatalogo } from "./catalogo.js";
import { registrarCombos } from "./catalogo-combos.js";
import type { Database } from "./db.js";
import type {
  PuertoDependenciasExternas,
  PuertoUsoExpediente,
} from "./dependencias-externas/puerto.js";
import { crearAdaptadorDependencias } from "./dependencias-externas/real.js";
import { type PuertoColaExportacionE2E, registrarE2E } from "./e2e.js";
import { crearAdaptadorAvisoE2E, crearAdaptadorColaE2E } from "./e2e-exportacion/index.js";
import { registrarGestorE2E } from "./e2e-gestor.js";
import { registrarEliminar } from "./eliminar.js";
import { registrarEmpresasEscritura } from "./empresas-escritura.js";
import { registrarEntidades } from "./entidades.js";
import { registrarEntidadesEscritura } from "./entidades-escritura.js";
import { registrarEntidadesFicha } from "./entidades-ficha.js";
import { registrarErrores } from "./errores.js";
import { registrarExpedientes } from "./expedientes.js";
import { registrarExportacion } from "./exportar.js";
import { registrarFicha } from "./ficha.js";
import { registrarHitos } from "./hitos.js";
import { type ConfigLanzadera, crearIdentidadLanzadera } from "./identidad/lanzadera/index.js";
import { crearIdentidadProvisional } from "./identidad/provisional/index.js";
import { registrarInformeTarea } from "./informe-tarea.js";
import { type OpcionesLimitesOperacion, registrarLimitesOperacion } from "./limites-operacion.js";
import { userContextFromIdentity } from "./logging-identidad.js";
import { registrarModificados } from "./modificados.js";
import { registrarMostrarEstado } from "./mostrar-estado.js";
import type { PuertoAvisoCambioE2E } from "./notificar-e2e.js";
import { registrarOrdenes, TODAS_LAS_ORDENES } from "./ordenes.js";
import { registrarRegistrar } from "./registrar.js";
import { registrarResumen } from "./resumen.js";
import { registrarMe } from "./rutas-me.js";
import { registrarSuministradores } from "./suministradores.js";
import { registrarTareas } from "./tareas.js";
import { registrarUsuarioTecnico } from "./usuario-tecnico.js";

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
  /** Entrada con el pase de la Lanzadera. Sin ella, el inicio de sesión provisional. */
  lanzadera?: ConfigLanzadera;
  /** Plugins extra, registrados tras el control de acceso. Hoy solo los usan las pruebas. */
  plugins?: FastifyPluginAsync[];
  /**
   * Lo que otras aplicaciones tienen vinculado a un expediente (Registrar lo consulta al quitar AGEDYS). Por
   * defecto, el adaptador real, que lee sus tablas `*_legacy`.
   */
  dependenciasExternas?: PuertoDependenciasExternas;
  /**
   * Cuántas filas de cada aplicación usan un expediente (impide eliminarlo, EXP-130). Por defecto, el
   * adaptador real, que cuenta en la transacción de la eliminación y falla cerrado si no puede leer una tabla.
   */
  usoExpediente?: PuertoUsoExpediente;
  /** Donde Enlazar encola la familia; por defecto, `TbE2ECola`. */
  colaExportacionE2E?: PuertoColaExportacionE2E;
  /** Aviso de cambio a E2E tras escribir un expediente; por defecto, el real (`NotifyChange`). */
  avisoCambioE2E?: PuertoAvisoCambioE2E;
  /**
   * Almacén de los anexos del expediente (`ANEXOS_ALMACEN`): carpeta del servidor, normalmente un volumen.
   * Sin él, la pestaña Anexos no puede guardar ni abrir documentos y se avisa en el log al arrancar.
   */
  almacenAnexos?: AlmacenAnexos;
  /** Structured ECS logger. Defaults to a standard instance disabled under NODE_ENV=test. */
  logger?: StructuredLogger;
  /** Cuotas por actor para operaciones costosas; por defecto `LIMITES_OPERACION_DEFECTO`. */
  limitesOperacion?: OpcionesLimitesOperacion;
  /** Marca ISO del último despliegue de la imagen; sin definir en desarrollo local. */
  despliegue?: string;
};

export async function buildApp({
  commit,
  despliegue,
  db,
  sessionSecret,
  webRoot,
  ahora = () => new Date(),
  trustProxy = false,
  lanzadera,
  plugins = [],
  dependenciasExternas,
  usoExpediente,
  colaExportacionE2E = crearAdaptadorColaE2E(ahora),
  avisoCambioE2E: avisoE2E = crearAdaptadorAvisoE2E({ db, ahora }),
  almacenAnexos,
  logger,
  limitesOperacion,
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

  if (almacenAnexos) {
    observability.info(
      "anexos.almacen",
      `Almacén de anexos activo (tamaño máximo ${Math.round(almacenAnexos.maxBytes / 1024 / 1024)} MB)`,
    );
  } else {
    observability.warn(
      "anexos.almacen",
      "ANEXOS_ALMACEN sin definir: la pestaña Anexos no puede guardar ni abrir documentos",
    );
  }

  // Con un proxy de confianza (TRUST_PROXY), X-Forwarded-Proto decide si la cookie es Secure.
  const app = Fastify({
    // `request.log` / `app.log` van al logger estructurado; `request.start`/`request.end` ya los
    // emite `registerObservability`, así que se apaga el registro de peticiones propio de Fastify.
    loggerInstance: createFastifyLogger(observability),
    logController: sinDirecciones(new LogController({ disableRequestLogging: true })),
    trustProxy:
      typeof trustProxy === "number" ? (_direccion, salto) => salto < trustProxy : trustProxy,
    // Exportar una lista envía hasta MAX_IDS_EXPORTACION (2.000) ids de hasta nueve cifras en la URL (unos
    // 20 KB), más que los 16 KB de cabeceras que Node admite por defecto (respondería 431).
    http: { maxHeaderSize: 32_768 },
  });

  const web = webRoot && existsSync(join(webRoot, "index.html")) ? webRoot : undefined;

  // `registrarAcceso` solo protege bajo /api: con una ruta en otro sitio, el servidor no arranca. Va antes que
  // cualquier ruta o complemento, que lo heredan. La única excepción es la que registra `fastifyStatic`.
  app.addHook("onRoute", ({ url, method }) => {
    if (url === "/api" || url.startsWith("/api/")) return;
    const metodos = [method].flat();
    if (web && url === "/*" && metodos.every((m) => m === "GET" || m === "HEAD")) return;
    throw new Error(`Ruta fuera de /api, sin control de acceso: ${metodos.join(",")} ${url}`);
  });

  registerObservability(app, observability, {
    userFromRequest: (request) =>
      request.identidad ? userContextFromIdentity(request.identidad) : undefined,
  });

  await app.register(fastifyCookie, { secret: sessionSecret });

  // El acceso va antes que cualquier ruta o plugin: sus hooks solo alcanzan lo registrado después.
  const identidad = lanzadera
    ? crearIdentidadLanzadera({
        ...lanzadera,
        db,
        ahora,
        anotar: (nota) => observability.warn("auth.pase", "Lanzadera pass note", { details: nota }),
      })
    : crearIdentidadProvisional({ db, ahora });
  registrarErrores(app);
  // Antes que el acceso, que puede dar de alta a la persona del pase: un rechazo no escribe nada.
  app.addHook("onRequest", exigirMismoOrigen);
  registrarAcceso(app, identidad.resolverIdentidad, identidad.rutasPublicas, {
    alResolver: (request) => setTraceUser(userContextFromIdentity(request.identidad)),
  });
  registrarAmbitos(app, TODAS_LAS_ORDENES);

  app.get(
    "/api/healthz",
    async (): Promise<Health> => ({
      status: "ok",
      commit,
      ...(despliegue ? { despliegue } : {}),
    }),
  );
  identidad.registrar(app);
  registrarLimitesOperacion(app, ahora, limitesOperacion);
  registrarMe(app, ahora, lanzadera !== undefined);
  registrarOrdenes(app);
  registrarMostrarEstado(app, db);
  registrarTareas(app, db, ahora);
  registrarResumen(app, db, ahora);
  registrarInformeTarea(app, db, ahora);
  registrarExpedientes(app, db, ahora);
  registrarExportacion(app, db, ahora);
  registrarBusqueda(app, db, ahora);
  registrarBusquedaTecnica(app, db, ahora);
  registrarFicha(app, db);
  registrarCombos(app, db);
  const adaptadorDependencias = crearAdaptadorDependencias(db);
  registrarRegistrar(app, db, ahora, avisoE2E, dependenciasExternas ?? adaptadorDependencias);
  registrarAlta(app, db, ahora, avisoE2E);
  registrarHitos(app, db, ahora, avisoE2E);
  registrarModificados(app, db, ahora, avisoE2E);
  await app.register(async (scoped) => {
    registrarAnexos(scoped, db, ahora, almacenAnexos);
  });
  registrarEntidadesFicha(app, db, ahora, avisoE2E);
  registrarSuministradores(app, db, ahora, avisoE2E);
  registrarCambiarTipo(app, db, ahora, avisoE2E);
  registrarEliminar(app, db, usoExpediente ?? adaptadorDependencias);
  registrarE2E(app, db, ahora, colaExportacionE2E);
  registrarGestorE2E(app, db, ahora);
  registrarCatalogo(app, db, ahora);
  registrarEntidades(app, db);
  registrarEntidadesEscritura(app, db, avisoE2E);
  registrarEmpresasEscritura(app, db, avisoE2E);
  registrarUsuarioTecnico(app, db, ahora);
  for (const plugin of plugins) await app.register(plugin);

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
