import { performance } from "node:perf_hooks";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  enterTraceContext,
  extractOrCreateTraceContext,
  setTraceUser,
  userContextFromIdentity,
} from "./context.js";
import type { StructuredLogger } from "./logger.js";
import type { TraceContext } from "./types.js";

declare module "fastify" {
  interface FastifyInstance {
    observability: StructuredLogger;
  }

  interface FastifyRequest {
    traceContext: TraceContext;
    requestStartTime: number;
    requestStartLogged: boolean;
  }
}

function cleanPath(url: string): string {
  return url.split("?")[0] ?? url;
}

export function logRequestStart(request: FastifyRequest, logger: StructuredLogger): void {
  if (request.requestStartLogged) return;
  request.requestStartLogged = true;

  if (request.identidad) {
    setTraceUser(userContextFromIdentity(request.identidad));
  }

  logger.emit("INFO", "request.start", `${request.method} ${cleanPath(request.url)}`, {
    category: "http",
    http: {
      request: {
        method: request.method,
        path: cleanPath(request.url),
        ...(request.routeOptions.url ? { route: request.routeOptions.url } : {}),
      },
    },
    client: { ip: request.ip },
  });
}

/**
 * Registers end-to-end tracing (`AsyncLocalStorage`, `X-Correlation-ID` response header),
 * `request.start` / `request.end` lifecycle logs, and structured `error` capture.
 * Must be registered BEFORE `registrarAcceso` so correlation context wraps identity resolution.
 */
export function registerObservability(app: FastifyInstance, logger: StructuredLogger): void {
  app.decorate("observability", logger);
  app.decorateRequest("traceContext", null as unknown as TraceContext);
  app.decorateRequest("requestStartTime", 0);
  app.decorateRequest("requestStartLogged", false);

  app.addHook("onRequest", async (request, reply) => {
    const traceContext = extractOrCreateTraceContext(request.headers);
    enterTraceContext(traceContext);
    request.traceContext = traceContext;
    request.requestStartTime = performance.now();
    request.requestStartLogged = false;
    reply.header("X-Correlation-ID", traceContext.correlation_id);
  });

  app.addHook("preHandler", async (request) => {
    logRequestStart(request, logger);
  });

  app.addHook("onSend", async (request, reply) => {
    if (request.traceContext && !reply.hasHeader("X-Correlation-ID")) {
      reply.header("X-Correlation-ID", request.traceContext.correlation_id);
    }
  });

  app.addHook("onError", async (request, _reply, error) => {
    if (request.identidad) {
      setTraceUser(userContextFromIdentity(request.identidad));
    }
    logRequestStart(request, logger);
    logger.error("error", `Unhandled error in ${request.method} ${cleanPath(request.url)}`, error, {
      category: "error",
      http: {
        request: {
          method: request.method,
          path: cleanPath(request.url),
          ...(request.routeOptions.url ? { route: request.routeOptions.url } : {}),
        },
      },
      client: { ip: request.ip },
    });
  });

  app.addHook("onResponse", async (request, reply) => {
    if (request.identidad) {
      setTraceUser(userContextFromIdentity(request.identidad));
    }
    logRequestStart(request, logger);

    const duration_ms = performance.now() - request.requestStartTime;
    const statusCode = reply.statusCode;
    const outcome = statusCode >= 400 ? "failure" : "success";
    const level = statusCode >= 500 ? "ERROR" : statusCode >= 400 ? "WARN" : "INFO";

    logger.emit(
      level,
      "request.end",
      `${request.method} ${cleanPath(request.url)} -> ${statusCode}`,
      {
        category: "http",
        outcome,
        duration_ms,
        http: {
          request: {
            method: request.method,
            path: cleanPath(request.url),
            ...(request.routeOptions.url ? { route: request.routeOptions.url } : {}),
          },
          response: {
            status_code: statusCode,
          },
        },
        client: { ip: request.ip },
      },
    );
  });
}
