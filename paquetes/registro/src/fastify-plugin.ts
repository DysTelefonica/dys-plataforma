import { performance } from "node:perf_hooks";
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest, LogController } from "fastify";
import {
  enterTraceContext,
  extractOrCreateTraceContext,
  runWithTraceContext,
  setTraceUser,
} from "./context.js";
import type { StructuredLogger } from "./logger.js";
import type { TraceContext, UserLogContext } from "./types.js";

declare module "fastify" {
  interface FastifyInstance {
    observability: StructuredLogger;
  }

  interface FastifyRequest {
    traceContext: TraceContext;
    requestStartTime: number;
    requestStartLogged: boolean;
    requestError: unknown;
    /** El fallo de lo que se estaba enviando, o de la propia respuesta. */
    responseStreamError: unknown;
    requestEndLogged: boolean;
  }
}

/**
 * Método y plantilla de la ruta. Nunca la dirección recibida: la escribe quien llama y puede llevar un correo, un
 * nombre o un pase. Sin ruta (un 404) solo queda el método.
 */
function httpDe(request: FastifyRequest) {
  const { url: route } = request.routeOptions;
  return {
    texto: `${request.method} ${route ?? "(sin ruta)"}`,
    peticion: { method: request.method, ...(route ? { route } : {}) },
  };
}

/**
 * El `LogController` de la aplicación, sin el único mensaje en el que Fastify escribe la dirección recibida aunque se
 * apaguen las líneas por petición. Recibe el objeto porque este paquete no depende de Fastify al ejecutarse.
 */
export function sinDirecciones<T extends LogController>(control: T): T {
  control.headersAlreadySent = (_error, request, reply) =>
    reply.log.warn(`Reply was already sent in ${httpDe(request).texto}`);
  return control;
}

const ERROR_INTERNO = "Se ha producido un error interno.";

/**
 * El cuerpo de un 500: texto fijo, nunca el mensaje del error, más el identificador de la petición con el que
 * `registerObservability` registra el error completo. El texto va en `error`, donde lo leen las webs.
 */
export function cuerpoErrorInterno(reply: FastifyReply): { error: string } {
  return { error: `${ERROR_INTERNO} Identificador: ${reply.request.traceContext.request_id}` };
}

export type ObservabilityOptions = {
  /**
   * Traduce la identidad de la aplicación (si la petición la tiene) al usuario neutro del registro.
   * Se consulta al terminar la petición o al fallar, para que esas líneas lleven el usuario.
   */
  userFromRequest?: (request: FastifyRequest) => UserLogContext | undefined;
};

function syncUser(request: FastifyRequest, options: ObservabilityOptions): void {
  const user = options.userFromRequest?.(request);
  if (user) setTraceUser(user);
}

export function logRequestStart(
  request: FastifyRequest,
  logger: StructuredLogger,
  options: ObservabilityOptions = {},
): void {
  if (request.requestStartLogged) return;
  request.requestStartLogged = true;

  syncUser(request, options);

  const { texto, peticion } = httpDe(request);
  logger.emit("INFO", "request.start", texto, {
    category: "http",
    http: { request: peticion },
    client: { ip: request.ip },
  });
}

/**
 * Registers end-to-end tracing (`AsyncLocalStorage`, `X-Correlation-ID` response header),
 * `request.start` / `request.end` lifecycle logs, and structured `error` capture.
 * Must be registered BEFORE `registrarAcceso` so correlation context wraps identity resolution.
 */
export function registerObservability(
  app: FastifyInstance,
  logger: StructuredLogger,
  options: ObservabilityOptions = {},
): void {
  app.decorate("observability", logger);
  app.decorateRequest("traceContext", null as unknown as TraceContext);
  app.decorateRequest("requestStartTime", 0);
  app.decorateRequest("requestStartLogged", false);
  app.decorateRequest("requestError", undefined);
  app.decorateRequest("responseStreamError", undefined);
  app.decorateRequest("requestEndLogged", false);

  /** El final de una respuesta que no se ha enviado entera. */
  const anotarCorte = (request: FastifyRequest, reply: FastifyReply) => {
    if (request.requestEndLogged) return;
    request.requestEndLogged = true;
    syncUser(request, options);
    logRequestStart(request, logger, options);
    const { texto, peticion } = httpDe(request);
    const error = request.responseStreamError;
    if (error !== undefined) {
      logger.error("error", `Response cut short in ${texto}`, error, {
        category: "error",
        http: { request: peticion },
        client: { ip: request.ip },
      });
    }
    // Que se vaya quien llama es normal; que falle lo que se enviaba, no.
    logger.emit(error === undefined ? "INFO" : "ERROR", "request.end", `${texto} -> cut short`, {
      category: "http",
      code: "http.response.cut",
      outcome: "failure",
      duration_ms: performance.now() - request.requestStartTime,
      http: {
        request: peticion,
        ...(reply.raw.headersSent ? { response: { status_code: reply.statusCode } } : {}),
      },
      client: { ip: request.ip },
    });
  };

  app.addHook("onRequest", async (request, reply) => {
    const traceContext = extractOrCreateTraceContext(request.headers);
    enterTraceContext(traceContext);
    request.traceContext = traceContext;
    request.requestStartTime = performance.now();
    request.requestStartLogged = false;
    reply.header("X-Correlation-ID", traceContext.correlation_id);
    const cortada = () => runWithTraceContext(traceContext, () => anotarCorte(request, reply));
    reply.raw.once("close", () => {
      if (reply.raw.writableFinished) return;
      // `destroy(error)` cierra la respuesta sin avisar del error.
      request.responseStreamError ??= reply.raw.errored ?? undefined;
      cortada();
    });
    // Con un error en la respuesta Fastify también llama a `onResponse`, como si se hubiera enviado: esto va antes.
    reply.raw.prependOnceListener("error", (error) => {
      request.responseStreamError ??= error;
      cortada();
    });
  });

  app.addHook("preHandler", async (request) => {
    logRequestStart(request, logger, options);
  });

  app.addHook("onSend", async (request, reply, payload) => {
    if (payload instanceof Readable) {
      payload.once("error", (error) => {
        request.responseStreamError ??= error;
      });
    }
    if (request.traceContext && !reply.hasHeader("X-Correlation-ID")) {
      reply.header("X-Correlation-ID", request.traceContext.correlation_id);
    }
    // Aquí y no en `onResponse`, que no se ejecuta si el cliente se va antes de la respuesta.
    const error = request.requestError;
    request.requestError = undefined;
    if (error === undefined || reply.statusCode < 500) return;
    // Fastify intenta responder con el mismo error que ha cortado la respuesta, y ese ya está anotado.
    if (error === request.responseStreamError) return;
    syncUser(request, options);
    logRequestStart(request, logger, options);
    const { texto, peticion } = httpDe(request);
    logger.error("error", `Unhandled error in ${texto}`, error, {
      category: "error",
      http: { request: peticion },
      client: { ip: request.ip },
    });
  });

  // `onError` va antes que el manejador de errores: aún no se sabe si es un rechazo previsto (4xx) o un fallo.
  app.addHook("onError", async (request, _reply, error) => {
    request.requestError = error;
  });

  app.addHook("onResponse", async (request, reply) => {
    if (request.requestEndLogged) return;
    request.requestEndLogged = true;
    syncUser(request, options);
    logRequestStart(request, logger, options);

    const duration_ms = performance.now() - request.requestStartTime;
    const statusCode = reply.statusCode;
    const outcome = statusCode >= 400 ? "failure" : "success";
    const level = statusCode >= 500 ? "ERROR" : statusCode >= 400 ? "WARN" : "INFO";

    const { texto, peticion } = httpDe(request);
    logger.emit(level, "request.end", `${texto} -> ${statusCode}`, {
      category: "http",
      outcome,
      duration_ms,
      http: { request: peticion, response: { status_code: statusCode } },
      client: { ip: request.ip },
    });
  });
}
