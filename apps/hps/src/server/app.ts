import { existsSync } from "node:fs";
import { join } from "node:path";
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
import type { Config } from "./config.js";
import { ejecutarConsulta } from "./consultas.js";
import { registrarControlSuplantacion } from "./control-suplantacion.js";
import type { Database } from "./db.js";
import { exportarResultadoXlsx } from "./exportar.js";
import { crearResolverIdentidad, SUPLANTACION_DESACTIVADA } from "./identidad.js";
import { contarIndicadores, listarIndicador } from "./indicadores.js";
import { opcionesEstado } from "./opciones.js";
import { consultaPersonal } from "./personal.js";

const RUTA_SALUD = "/api/healthz";
const SIN_ACCESO = "No tiene acceso a HPS. Pídalo a quien administra la Lanzadera.";
const SUPLANTANDO =
  "No se puede entrar en HPS con este modo de ver o actuar como otra persona. Salga antes de ese modo en la Lanzadera.";
const PETICION_NO_VALIDA = "La petición no es válida.";
const CSP_HTML =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

export type AppOptions = {
  logger: StructuredLogger;
  /** Directory with the compiled web assets. If omitted or missing index.html, static serving is skipped. */
  webRoot?: string;
  /** Database pool for audit logging and queries; without it, impersonation is rejected. Closed by the app. */
  db?: Kysely<Database>;
};

export async function buildApp(
  config: Config,
  { logger, webRoot, db }: AppOptions,
): Promise<FastifyInstance> {
  const suplantando = new WeakSet<FastifyRequest>();
  // Fails fast before listening if Lanzadera JWKS are missing or invalid.
  const resolverIdentidad = crearResolverIdentidad(config, db !== undefined, (nota, request) => {
    logger.warn("auth.pase", "Lanzadera pass note", { details: nota });
    // This reason is only emitted after pass verification succeeds.
    if (request && nota.motivo === SUPLANTACION_DESACTIVADA) suplantando.add(request);
  });

  const app = Fastify({
    loggerInstance: createFastifyLogger(logger),
    logController: sinDirecciones(new LogController({ disableRequestLogging: true })),
  });

  if (db) app.addHook("onClose", () => db.destroy());

  const web = webRoot && existsSync(join(webRoot, "index.html")) ? webRoot : undefined;

  // Reject any route registered outside /api (except static GET/HEAD /*).
  app.addHook("onRoute", ({ url, method }) => {
    if (url === "/api" || url.startsWith("/api/")) return;
    const metodos = [method].flat();
    if (web && url === "/*" && metodos.every((m) => m === "GET" || m === "HEAD")) return;
    throw new Error(`Ruta fuera de /api, sin control de acceso: ${metodos.join(",")} ${url}`);
  });

  // Only explicit 4xx errors are client rejections; normalize Fastify FST_* messages to Spanish.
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

  // Log only opaque identifiers; never names or emails.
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

  // Defense-in-depth security headers.
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    if (esApi(request)) {
      reply.header("Cache-Control", "no-store");
    }
    const contentType = String(reply.getHeader("content-type") ?? "");
    if (contentType.includes("text/html")) {
      reply.header("Content-Security-Policy", CSP_HTML);
    }
    return payload;
  });

  // Turn rejected impersonation 401 into 403 with explicit code.
  app.addHook("preSerialization", async (request, reply, cuerpo) => {
    if (reply.statusCode !== 401 || !suplantando.has(request)) return cuerpo;
    reply.code(403);
    return { error: SUPLANTANDO, codigo: SUPLANTACION };
  });

  registrarAcceso(app, resolverIdentidad, []);
  if (db) registrarControlSuplantacion(app, db);
  app.addHook("onRequest", async (request, reply) => {
    if (!request.identidad || request.identidad.tieneAcceso) return;
    if (request.routeOptions.url === RUTA_SALUD) return;
    return reply.code(403).send({ error: SIN_ACCESO });
  });
  app.addHook("onRequest", exigirMismoOrigen);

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
    return {
      nombre: identidad.nombre,
      rol: identidad.rol,
      tablero: true,
      ...(config.entornoPruebas && { entornoPruebas: true }),
      ...(identidad.suplantacion && {
        suplantacion: {
          actor: identidad.suplantacion.actor.nombre,
          modo: identidad.suplantacion.modo,
        },
      }),
    };
  });

  // Read-only rail queries (Administrador and Calidad); any parse error is a 400 client rejection.
  if (db) {
    app.get<{ Params: { preset: string }; Querystring: Record<string, string> }>(
      "/api/consultas/:preset",
      async ({ identidad, params, query }) => {
        if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
        const paramsLimpios: Record<string, string | undefined> = { ...query };
        return ejecutarConsulta(db, params.preset, paramsLimpios);
      },
    );

    app.get("/api/consultas/estado/opciones", async ({ identidad }) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      return opcionesEstado(db);
    });

    app.get<{ Params: { preset: string }; Querystring: Record<string, string> }>(
      "/api/consultas/:preset/exportar.xlsx",
      async ({ identidad, params, query }, reply) => {
        if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
        const paramsLimpios: Record<string, string | undefined> = { ...query };
        const resultado = await ejecutarConsulta(db, params.preset, paramsLimpios);
        return exportarResultadoXlsx(reply, params.preset, resultado);
      },
    );

    app.get<{ Querystring: Record<string, string> }>(
      "/api/personal",
      async ({ identidad, query }) => {
        if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
        return { filas: await consultaPersonal(db, { ...query }) };
      },
    );

    app.get("/api/indicadores", async ({ identidad }) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      return { indicadores: await contarIndicadores(db) };
    });

    app.get<{ Params: { indicador: string }; Querystring: Record<string, string> }>(
      "/api/indicadores/:indicador",
      async ({ identidad, params, query }) => {
        if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
        return listarIndicador(db, params.indicador, { ...query });
      },
    );
  }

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
