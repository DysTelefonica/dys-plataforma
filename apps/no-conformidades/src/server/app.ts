import { existsSync } from "node:fs";
import { join } from "node:path";
import { esApi, exigirMismoOrigen, METODOS_SEGUROS, registrarAcceso } from "@dys/identidad";
import {
  createFastifyLogger,
  cuerpoErrorInterno,
  registerObservability,
  type StructuredLogger,
  sinDirecciones,
} from "@dys/registro";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyRequest, LogController } from "fastify";
import type { Kysely } from "kysely";
import { MENSAJES_DOCUMENTO } from "../shared/documentos-proyecto.js";
import type { Health } from "../shared/health.js";
import { type Me, SUPLANTACION } from "../shared/me.js";
import { registrarAccionesProyecto } from "./acciones-proyecto.js";
import { registrarAltaProyecto } from "./alta-proyecto.js";
import { registrarAuditorias } from "./auditorias.js";
import { registrarBorradoAccionesProyecto } from "./borrado-acciones-proyecto.js";
import type { Config } from "./config.js";
import { registrarControlEficacia } from "./control-eficacia.js";
import { registrarControlSuplantacion } from "./control-suplantacion.js";
import { avisarDelError, registrarCorreos } from "./correos.js";
import type { Database } from "./db.js";
import { registrarDocumentosProyecto } from "./documentos.js";
import { registrarEscrituraDocumentos } from "./documentos-proyecto.js";
import { registrarEdicionAuditoria } from "./edicion-auditoria.js";
import { registrarEdicionProyecto } from "./edicion-proyecto.js";
import { registrarEscrituraNcAuditoria } from "./escritura-nc-auditoria.js";
import { registrarFichaProyecto } from "./ficha-proyecto.js";
import { abrirCarpeta } from "./fichero-proyecto.js";
import { crearResolverIdentidad, esDeCalidad, SUPLANTACION_DESACTIVADA } from "./identidad.js";
import { registrarIndicadores } from "./indicadores.js";
import { registrarInformes } from "./informes.js";
import { registrarNcProyecto } from "./nc-proyecto.js";
import { registrarNotasBorradoProyecto } from "./notas-borrado-proyecto.js";
import { registrarRiesgosProyecto } from "./riesgos-proyecto.js";
import { registrarSeguimiento } from "./seguimiento.js";
import { registrarTareasProyecto } from "./tareas-proyecto.js";
import { registrarTiposProyecto } from "./tipos-proyecto.js";
import { registrarVinculadaProyecto } from "./vinculada-proyecto.js";

const RUTA_SALUD = "/api/healthz";
const SIN_ACCESO = "No tiene acceso a No Conformidades. Pídalo a quien administra la Lanzadera.";
const SUPLANTANDO =
  "No se puede entrar en No Conformidades con este modo de ver o actuar como otra persona. Salga antes de ese modo en la Lanzadera.";
const SOLO_CALIDAD = "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.";
const PETICION_NO_VALIDA = "La petición no es válida.";
/** Para que llegue entera una petición: 50 MB por una línea lenta. Una subida colgada no guarda su sitio para siempre. */
const PLAZO_PETICION_MS = 5 * 60 * 1000;

export type AppOptions = {
  logger: StructuredLogger;
  /** Directorio con la web compilada. Si se omite o está vacío, no se sirve. */
  webRoot?: string;
  /**
   * De donde salen los datos y donde se anota lo que se hace viendo o actuando como otra persona; sin ella, la
   * búsqueda responde 503 y nadie entra así. La cierra la aplicación.
   */
  db?: Kysely<Database>;
};

export async function buildApp(
  config: Config,
  { logger, webRoot, db }: AppOptions,
): Promise<FastifyInstance> {
  const suplantando = new WeakSet<FastifyRequest>();
  // Falla aquí, antes de abrir ningún puerto, si las claves de la Lanzadera faltan o no valen.
  const resolverIdentidad = crearResolverIdentidad(config, db !== undefined, (nota, request) => {
    logger.warn("auth.pase", "Lanzadera pass note", { details: nota });
    // Este motivo solo se da con el pase ya verificado: uno falso o caducado da otro.
    if (request && nota.motivo === SUPLANTACION_DESACTIVADA) suplantando.add(request);
  });

  const app = Fastify({
    // Fastify quita el de Node.
    requestTimeout: PLAZO_PETICION_MS,
    // `request.start`/`request.end` ya los emite `registerObservability`: se apaga el registro propio de Fastify.
    loggerInstance: createFastifyLogger(logger),
    logController: sinDirecciones(new LogController({ disableRequestLogging: true })),
  });

  if (db) app.addHook("onClose", () => db.destroy());

  const web = webRoot && existsSync(join(webRoot, "index.html")) ? webRoot : undefined;

  // `registrarAcceso` solo pide el pase bajo /api: con una ruta en otro sitio, el servidor no arranca. Va antes que
  // cualquier ruta o complemento, que lo heredan. La única excepción es la que registra `fastifyStatic`.
  app.addHook("onRoute", ({ url, method }) => {
    if (url === "/api" || url.startsWith("/api/")) return;
    const metodos = [method].flat();
    if (web && url === "/*" && metodos.every((m) => m === "GET" || m === "HEAD")) return;
    throw new Error(`Ruta fuera de /api, sin control de acceso: ${metodos.join(",")} ${url}`);
  });

  // Solo es un rechazo el error que trae su propio 4xx. De lo demás, el detalle va únicamente al registro
  // (`registerObservability`). El texto va en `error`, donde lo lee la web; los de Fastify están en inglés.
  app.setErrorHandler((error, request, reply) => {
    const { statusCode, status, code, message } = (error instanceof Error ? error : {}) as {
      statusCode?: number;
      status?: number;
      code?: string;
      message?: string;
    };
    const estado = statusCode ?? status ?? 500;
    if (estado >= 400 && estado < 500) {
      const conFichero = request.headers["content-type"]?.startsWith("multipart/form-data");
      const texto =
        code === "FST_ERR_CTP_BODY_TOO_LARGE" && conFichero
          ? MENSAJES_DOCUMENTO.demasiadoGrande(config.maxBytesAnexos)
          : code?.startsWith("FST_")
            ? PETICION_NO_VALIDA
            : message;
      return reply.code(estado).send({ statusCode: estado, error: texto, message: texto });
    }
    // Sin esperar: la respuesta no depende del aviso.
    void avisarDelError(db, config.correo, request.log, {
      identidad: request.identidad,
      ruta: `${request.method} ${request.routeOptions.url ?? ""}`,
      error,
      // El del registro: el de Fastify no sale en él.
      peticion: request.traceContext.request_id,
    });
    return reply.code(500).send(cuerpoErrorInterno(reply));
  });

  // Solo el identificador: los nombres no se registran.
  registerObservability(app, logger, {
    userFromRequest: ({ identidad }) =>
      identidad
        ? {
            id: identidad.usuarioId,
            ...(identidad.suplantacion && {
              actor_id: identidad.suplantacion.actor.id,
              impersonation_mode: identidad.suplantacion.modo,
            }),
          }
        : undefined,
  });

  // Sigue sin entrar: solo cambia el 401 de `registrarAcceso` por una respuesta que dice el motivo.
  app.addHook("preSerialization", async (request, reply, cuerpo) => {
    if (reply.statusCode !== 401 || !suplantando.has(request)) return cuerpo;
    reply.code(403);
    return { error: SUPLANTANDO, codigo: SUPLANTACION };
  });

  // El acceso va antes que cualquier ruta: sus hooks solo alcanzan lo registrado después.
  registrarAcceso(app, resolverIdentidad, []);
  if (db) registrarControlSuplantacion(app, db);
  app.addHook("onRequest", async (request, reply) => {
    if (!request.identidad || request.identidad.tieneAcceso) return;
    if (request.routeOptions.url === RUTA_SALUD) return;
    return reply.code(403).send({ error: SIN_ACCESO });
  });
  app.addHook("onRequest", exigirMismoOrigen);
  // Aquí, y no en cada ruta, para que ninguna que escriba pueda olvidarlo.
  app.addHook("onRequest", async (request, reply) => {
    if (METODOS_SEGUROS.has(request.method) || !esApi(request)) return;
    if (!esDeCalidad(request.identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
  });

  app.get(
    RUTA_SALUD,
    async (): Promise<Health> => ({
      status: "ok",
      commit: config.commit,
      ...(config.despliegue ? { despliegue: config.despliegue } : {}),
    }),
  );
  app.get("/api/me", async ({ identidad }): Promise<Me> => {
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const { nombre, rol, suplantacion } = identidad;
    // Para pintar el menú, que no protege nada: cada ruta comprueba el permiso por su cuenta.
    return {
      nombre,
      rol,
      tablero: esDeCalidad(identidad),
      ...(config.entornoPruebas && { entornoPruebas: true }),
      ...(suplantacion && {
        suplantacion: { actor: suplantacion.actor.nombre, modo: suplantacion.modo },
      }),
    };
  });
  registrarNcProyecto(app, db);
  registrarFichaProyecto(app, db);
  registrarRiesgosProyecto(app, db);
  registrarAltaProyecto(app, db);
  registrarVinculadaProyecto(app, db);
  registrarEdicionProyecto(app, db);
  registrarControlEficacia(app, db);
  registrarNotasBorradoProyecto(app, db);
  registrarAccionesProyecto(app, db);
  const carpeta = abrirCarpeta(config.raizAnexos, config.maxBytesAnexos);
  registrarTareasProyecto(app, db, carpeta);
  registrarEscrituraDocumentos(app, db, carpeta);
  registrarBorradoAccionesProyecto(app, db);
  registrarDocumentosProyecto(app, db, config.raizAnexos);
  registrarAuditorias(app, db, config.raizAnexosAuditorias);
  const deAuditorias = abrirCarpeta(config.raizAnexosAuditorias, config.maxBytesAnexos);
  registrarEscrituraNcAuditoria(app, db, deAuditorias);
  registrarEdicionAuditoria(app, db, deAuditorias);
  registrarSeguimiento(app, db);
  registrarTiposProyecto(app, db);
  registrarIndicadores(app, db);
  registrarCorreos(app, db, config.correo);
  registrarInformes(app, db, config.raizPlantillas);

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
