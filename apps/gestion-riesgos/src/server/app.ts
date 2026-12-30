import { existsSync } from "node:fs";
import { join } from "node:path";
import type { PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import { esApi, exigirMismoOrigen, registrarAcceso } from "@dys/identidad";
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
import type { Health } from "../shared/health.js";
import { type Me, SUPLANTACION } from "../shared/me.js";
import { crearCarpetaAnexos, registrarParserMultipart } from "./almacen-anexos.js";
import { registrarRutasAnexosEscritura } from "./anexos-escritura.js";
import { registrarRutasArbol } from "./arbol.js";
import { registrarRutasBiblioteca } from "./biblioteca.js";
import type { Config } from "./config.js";
import { registrarControlSuplantacion } from "./control-suplantacion.js";
import type { Database } from "./db.js";
import { registrarRutasEdicionesEscritura } from "./ediciones-escritura.js";
import { registrarRutasEstadosRiesgoEscritura } from "./estados-riesgo-escritura.js";
import { registrarRutasFichaRiesgo } from "./ficha-riesgo.js";
import { registrarRutasGestiones } from "./gestiones.js";
import { crearResolverIdentidad, esDeCalidad, SUPLANTACION_DESACTIVADA } from "./identidad.js";
import { registrarRutasMaterializaciones } from "./materializaciones-escritura.js";
import { registrarRutasPlanesEscritura } from "./planes-escritura.js";
import { registrarRutasProyecto } from "./proyecto.js";
import { registrarRutasProyectosEscritura } from "./proyectos-escritura.js";
import { registrarRutasPublicacion } from "./publicacion-escritura.js";
import { registrarRutasPublicacionPublicar } from "./publicacion-publicar-rutas.js";
import { registrarRutasRiesgosEscritura } from "./riesgos-escritura.js";
import { registrarRutasTareas } from "./tareas.js";

const RUTA_SALUD = "/api/healthz";
const SIN_ACCESO = "No tiene acceso a Gestión de Riesgos. Pídalo a quien administra la Lanzadera.";
const SUPLANTANDO =
  "No se puede entrar en Gestión de Riesgos con este modo de ver o actuar como otra persona. Salga antes de ese modo en la Lanzadera.";
const PETICION_NO_VALIDA = "La petición no es válida.";
const PLAZO_PETICION_MS = 5 * 60 * 1000;

export type AppOptions = {
  logger: StructuredLogger;
  /** Directory with the built web bundle. Omitted or empty disables static serving. */
  webRoot?: string;
  /** Database pool for queries and impersonation audit; closed on app shutdown. */
  db?: Kysely<Database>;
  /** Optional annex storage port override (defaults to `config.raizAnexos` via filesystem adapter). */
  almacenAnexos?: PuertoAlmacenAnexos;
};

export async function buildApp(
  config: Config,
  { logger, webRoot, db, almacenAnexos }: AppOptions,
): Promise<FastifyInstance> {
  const suplantando = new WeakSet<FastifyRequest>();
  // Impersonation is enabled only when an audit database is wired in.
  const resolverIdentidad = crearResolverIdentidad(config, db !== undefined, (nota, request) => {
    logger.warn("auth.pase", "Lanzadera pass note", { details: nota });
    if (request && nota.motivo === SUPLANTACION_DESACTIVADA) suplantando.add(request);
  });

  const app = Fastify({
    requestTimeout: PLAZO_PETICION_MS,
    loggerInstance: createFastifyLogger(logger),
    logController: sinDirecciones(new LogController({ disableRequestLogging: true })),
  });

  if (db) app.addHook("onClose", () => db.destroy());

  const web = webRoot && existsSync(join(webRoot, "index.html")) ? webRoot : undefined;

  // Guard: `registrarAcceso` only enforces passes under /api; fail at startup if any other route is registered.
  app.addHook("onRoute", ({ url, method }) => {
    if (url === "/api" || url.startsWith("/api/")) return;
    const metodos = [method].flat();
    if (web && url === "/*" && metodos.every((m) => m === "GET" || m === "HEAD")) return;
    throw new Error(`Ruta fuera de /api, sin control de acceso: ${metodos.join(",")} ${url}`);
  });

  // Spanish 4xx messages; 5xx hides internal details behind the request identifier.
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

  // Log only identifiers, never names or PII.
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

  // Rewrite 401 from rejected impersonation passes into an explanatory 403.
  app.addHook("preSerialization", async (request, reply, cuerpo) => {
    if (reply.statusCode !== 401 || !suplantando.has(request)) return cuerpo;
    reply.code(403);
    return { error: SUPLANTANDO, codigo: SUPLANTACION };
  });

  // Access hooks must precede all routes.
  registrarAcceso(app, resolverIdentidad, []);
  if (db) registrarControlSuplantacion(app, db);
  app.addHook("onRequest", async (request, reply) => {
    if (!request.identidad || request.identidad.tieneAcceso) return;
    if (request.routeOptions.url === RUTA_SALUD) return;
    return reply.code(403).send({ error: SIN_ACCESO });
  });
  app.addHook("onRequest", exigirMismoOrigen);

  const carpetaAnexos = crearCarpetaAnexos({
    raiz: config.raizAnexos,
    almacen: almacenAnexos,
    maxBytes: config.maxBytesAnexos,
  });
  registrarParserMultipart(app, config.maxBytesAnexos);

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
    return {
      nombre,
      rol,
      tablero: esDeCalidad(identidad),
      ...(suplantacion && {
        suplantacion: { actor: suplantacion.actor.nombre, modo: suplantacion.modo },
      }),
    };
  });

  registrarRutasGestiones(app, db);
  registrarRutasArbol(app, db);
  registrarRutasRiesgosEscritura(app, db);
  registrarRutasEstadosRiesgoEscritura(app, db);
  registrarRutasMaterializaciones(app, db);
  registrarRutasPlanesEscritura(app, db);
  registrarRutasFichaRiesgo(app, db, carpetaAnexos !== undefined);
  registrarRutasAnexosEscritura(app, db, carpetaAnexos);
  registrarRutasPublicacion(app, db, carpetaAnexos);
  registrarRutasPublicacionPublicar(app, db, carpetaAnexos);
  registrarRutasBiblioteca(app, db);
  registrarRutasProyecto(app, db);
  registrarRutasProyectosEscritura(app, db);
  registrarRutasEdicionesEscritura(app, db);
  registrarRutasTareas(app, db);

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
