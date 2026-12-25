import { existsSync } from "node:fs";
import { join } from "node:path";
import { esApi, exigirMismoOrigen, registrarAcceso } from "@dys/identidad";
import { createFastifyLogger, registerObservability, type StructuredLogger } from "@dys/registro";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyRequest, LogController } from "fastify";
import type { Health } from "../shared/health.js";
import { type Me, SUPLANTACION } from "../shared/me.js";
import type { Config } from "./config.js";
import { crearResolverIdentidad } from "./identidad.js";

const RUTA_SALUD = "/api/healthz";
const SIN_ACCESO = "No tiene acceso a No Conformidades. Pídalo a quien administra la Lanzadera.";
const SUPLANTANDO =
  "No se puede entrar en No Conformidades mientras ve o actúa como otra persona. Salga antes de ese modo en la Lanzadera.";

export type AppOptions = {
  logger: StructuredLogger;
  /** Directorio con la web compilada. Si se omite o está vacío, no se sirve. */
  webRoot?: string;
};

export async function buildApp(
  config: Config,
  { logger, webRoot }: AppOptions,
): Promise<FastifyInstance> {
  const suplantando = new WeakSet<FastifyRequest>();
  // Falla aquí, antes de abrir ningún puerto, si las claves de la Lanzadera faltan o no valen.
  const resolverIdentidad = crearResolverIdentidad(config, (nota, request) => {
    logger.warn("auth.pase", "Lanzadera pass note", { details: nota });
    // `@dys/identidad` solo da este motivo con el pase ya verificado: uno falso o caducado da otro.
    if (request && nota.motivo === "suplantacion_desactivada") suplantando.add(request);
  });

  const app = Fastify({
    // `request.start`/`request.end` ya los emite `registerObservability`: se apaga el registro propio de Fastify.
    loggerInstance: createFastifyLogger(logger),
    logController: new LogController({ disableRequestLogging: true }),
  });

  // Solo el identificador: los nombres no se registran.
  registerObservability(app, logger, {
    userFromRequest: ({ identidad }) => (identidad ? { id: identidad.usuarioId } : undefined),
  });

  // Sigue sin entrar: solo cambia el 401 de `registrarAcceso` por una respuesta que dice el motivo.
  app.addHook("preSerialization", async (request, reply, cuerpo) => {
    if (reply.statusCode !== 401 || !suplantando.has(request)) return cuerpo;
    reply.code(403);
    return { error: SUPLANTANDO, codigo: SUPLANTACION };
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
    const { nombre, rol } = identidad;
    // Para pintar el menú, que no protege nada: cada ruta comprueba el permiso por su cuenta.
    return { nombre, rol, tablero: rol !== "tecnico" };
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
