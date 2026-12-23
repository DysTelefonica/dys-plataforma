import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, randomUUID } from "node:crypto";
import type { Identidad } from "../identidad/puerto.js";
import type { TraceContext, UserLogContext } from "./types.js";

export const CORRELATION_ID_HEADER = "x-correlation-id";
export const REQUEST_ID_HEADER = "x-request-id";
export const TRACE_ID_HEADER = "x-trace-id";
export const SPAN_ID_HEADER = "x-span-id";

const SAFE_ID_RE = /^[A-Za-z0-9._:/-]{1,128}$/;

const traceStorage = new AsyncLocalStorage<TraceContext>();

export function generateSpanId(): string {
  return randomBytes(8).toString("hex");
}

export function generateTraceId(): string {
  return randomBytes(16).toString("hex");
}

function readHeaderValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(direct)) return direct[0]?.trim();
  return direct?.trim();
}

export function sanitizeInboundId(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return SAFE_ID_RE.test(raw) ? raw : undefined;
}

export function extractOrCreateTraceContext(
  headers: Record<string, string | string[] | undefined> = {},
): TraceContext {
  const correlation_id =
    sanitizeInboundId(readHeaderValue(headers, CORRELATION_ID_HEADER)) ??
    sanitizeInboundId(readHeaderValue(headers, REQUEST_ID_HEADER)) ??
    randomUUID();
  const trace_id =
    sanitizeInboundId(readHeaderValue(headers, TRACE_ID_HEADER)) ?? generateTraceId();
  const request_id = randomUUID();
  const span_id = generateSpanId();

  return {
    correlation_id,
    trace_id,
    span_id,
    request_id,
  };
}

export function getTraceContext(): TraceContext | undefined {
  return traceStorage.getStore();
}

export function enterTraceContext(context: TraceContext): void {
  traceStorage.enterWith(context);
}

export function runWithTraceContext<T>(context: TraceContext, fn: () => T): T {
  return traceStorage.run(context, fn);
}

export function withChildSpan<T>(fn: (context: TraceContext) => T): T {
  const parent = traceStorage.getStore();
  const child: TraceContext = parent
    ? { ...parent, span_id: generateSpanId() }
    : extractOrCreateTraceContext();
  return traceStorage.run(child, () => fn(child));
}

export function setTraceUser(user: UserLogContext | undefined): void {
  const store = traceStorage.getStore();
  if (store) {
    store.user = user;
  }
}

export function userContextFromIdentity(identidad: Identidad | null): UserLogContext | undefined {
  if (!identidad) return undefined;
  const roles = identidad.esAdmin ? [identidad.perfil, "admin"] : [identidad.perfil];
  const user: UserLogContext = {
    id: identidad.usuarioId,
    name: identidad.nombre,
    roles,
  };
  if (identidad.suplantacion) {
    user.actor_id = identidad.suplantacion.actor.id;
    user.actor_name = identidad.suplantacion.actor.nombre;
    user.impersonation_mode = identidad.suplantacion.modo;
  }
  return user;
}

/**
 * Returns tracing headers to propagate `correlation.id`, `trace.id`, `span.id` and `request.id`
 * to outgoing HTTP calls, internal services, or background jobs.
 */
export function getOutgoingTraceHeaders(
  extra: Record<string, string> = {},
): Record<string, string> {
  const ctx = traceStorage.getStore();
  if (!ctx) return { ...extra };
  return {
    ...extra,
    "X-Correlation-ID": ctx.correlation_id,
    "X-Trace-ID": ctx.trace_id,
    "X-Span-ID": ctx.span_id,
    "X-Request-ID": ctx.request_id,
  };
}
