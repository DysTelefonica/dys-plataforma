import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { getOutgoingTraceHeaders, getTraceContext, withChildSpan } from "./context.js";
import { redactRecord, sanitizeString, serializeError } from "./redact.js";
import {
  type AuditLogInput,
  type DependencyMeasureInput,
  type EventCategory,
  LOG_LEVEL_WEIGHT,
  type LogFields,
  type LoggerOptions,
  type LogLevel,
  type LogSink,
  type StructuredLogEvent,
} from "./types.js";

/** `event.code`: minúsculas, dígitos y `_`, en segmentos separados por `.`; máximo 64 caracteres. */
export const CODIGO_EVENTO_VALIDO = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;

function normalizeDurationMs(raw: number | undefined): number | undefined {
  if (raw === undefined || !Number.isFinite(raw) || raw < 0) return undefined;
  return Math.round(raw * 100) / 100;
}

export class StructuredLogger {
  private readonly serviceName: string;
  private readonly environment: string;
  private readonly version?: string;
  private readonly levelWeight: number;
  private readonly enabled: boolean;
  private readonly stdout: LogSink;
  private readonly stderr: LogSink;
  private readonly now: () => Date;

  constructor(options: LoggerOptions) {
    this.serviceName = options.serviceName;
    this.environment = options.environment;
    this.version = options.version;
    const level: LogLevel = options.level ?? "INFO";
    this.levelWeight = LOG_LEVEL_WEIGHT[level];
    this.enabled = options.enabled ?? true;
    this.stdout = options.stdout ?? process.stdout;
    this.stderr = options.stderr ?? process.stderr;
    this.now = options.now ?? (() => new Date());
  }

  isLevelEnabled(level: LogLevel): boolean {
    return this.enabled && LOG_LEVEL_WEIGHT[level] >= this.levelWeight;
  }

  emit(
    level: LogLevel,
    action: string,
    message: string,
    fields: LogFields = {},
    err?: unknown,
  ): void {
    if (!this.isLevelEnabled(level)) return;

    const trace = getTraceContext();
    const correlationId = trace?.correlation_id ?? randomUUID();
    const durationMs = normalizeDurationMs(fields.duration_ms);
    const category: EventCategory =
      fields.category ?? (err !== undefined ? "error" : "application");

    const event: StructuredLogEvent = {
      dys: { schema_version: 1 },
      ecs: { version: "8.17.0" },
      "@timestamp": this.now().toISOString(),
      log: { level },
      service: this.version
        ? { name: this.serviceName, environment: this.environment, version: this.version }
        : { name: this.serviceName, environment: this.environment },
      correlation: { id: correlationId },
      event: {
        category,
        action,
        ...(fields.code !== undefined &&
        fields.code.length <= 64 &&
        CODIGO_EVENTO_VALIDO.test(fields.code)
          ? { code: fields.code }
          : {}),
        ...(fields.outcome ? { outcome: fields.outcome } : {}),
        ...(durationMs !== undefined
          ? { duration_ms: durationMs, duration: Math.round(durationMs * 1_000_000) }
          : {}),
      },
      message: sanitizeString(message),
    };

    if (trace) {
      event.trace = { id: trace.trace_id };
      event.span = { id: trace.span_id };
      event.request = { id: trace.request_id };
    }

    const user = fields.user ?? trace?.user;
    if (user) event.user = user;
    if (fields.http) event.http = fields.http;
    if (fields.client) event.client = fields.client;
    if (fields.dependency) {
      event.dependency = {
        type: fields.dependency.type,
        target: sanitizeString(fields.dependency.target),
        operation: sanitizeString(fields.dependency.operation),
      };
    }
    if (fields.resource) event.resource = fields.resource;
    if (err !== undefined) event.error = serializeError(err);

    const sanitizedDetails = redactRecord(fields.details);
    if (sanitizedDetails) event.details = sanitizedDetails;

    const line = `${JSON.stringify(event)}\n`;
    const sink = level === "ERROR" || level === "FATAL" ? this.stderr : this.stdout;
    sink.write(line);
  }

  debug(action: string, message: string, fields?: LogFields): void {
    this.emit("DEBUG", action, message, fields);
  }

  info(action: string, message: string, fields?: LogFields): void {
    this.emit("INFO", action, message, fields);
  }

  warn(action: string, message: string, fields?: LogFields): void {
    this.emit("WARN", action, message, fields);
  }

  error(action: string, message: string, err?: unknown, fields?: LogFields): void {
    this.emit("ERROR", action, message, { ...fields, outcome: fields?.outcome ?? "failure" }, err);
  }

  fatal(action: string, message: string, err?: unknown, fields?: LogFields): void {
    this.emit("FATAL", action, message, { ...fields, outcome: fields?.outcome ?? "failure" }, err);
  }

  audit(input: AuditLogInput): void {
    const level: LogLevel = input.outcome === "success" ? "INFO" : "WARN";
    this.emit(level, input.action, input.message ?? `Audit event: ${input.action}`, {
      category: "audit",
      outcome: input.outcome,
      resource: input.resource,
      user: input.user,
      duration_ms: input.duration_ms,
      details: input.details,
    });
  }

  async measureDependency<T>(input: DependencyMeasureInput, fn: () => Promise<T>): Promise<T> {
    return withChildSpan(async () => {
      const start = performance.now();
      try {
        const result = await fn();
        const duration_ms = performance.now() - start;
        this.emit("INFO", "dependency.call", `${input.target}:${input.operation}`, {
          category: "dependency",
          outcome: "success",
          duration_ms,
          dependency: {
            type: input.type,
            target: input.target,
            operation: input.operation,
          },
          details: input.details,
        });
        return result;
      } catch (err) {
        const duration_ms = performance.now() - start;
        this.emit(
          "ERROR",
          "dependency.call",
          `${input.target}:${input.operation} failed`,
          {
            category: "dependency",
            outcome: "failure",
            duration_ms,
            dependency: {
              type: input.type,
              target: input.target,
              operation: input.operation,
            },
            details: input.details,
          },
          err,
        );
        throw err;
      }
    });
  }

  async measureBlock<T>(
    action: string,
    fn: () => Promise<T>,
    fields: Omit<LogFields, "duration_ms" | "outcome"> = {},
  ): Promise<T> {
    return withChildSpan(async () => {
      const start = performance.now();
      try {
        const result = await fn();
        const duration_ms = performance.now() - start;
        this.emit("INFO", action, `${action} completed`, {
          ...fields,
          category: fields.category ?? "application",
          outcome: "success",
          duration_ms,
        });
        return result;
      } catch (err) {
        const duration_ms = performance.now() - start;
        this.emit(
          "ERROR",
          action,
          `${action} failed`,
          {
            ...fields,
            category: fields.category ?? "application",
            outcome: "failure",
            duration_ms,
          },
          err,
        );
        throw err;
      }
    });
  }

  async tracedFetch(
    target: string,
    input: string | URL,
    init: RequestInit = {},
    fetchImpl: typeof fetch = fetch,
  ): Promise<Response> {
    const method = (init.method ?? "GET").toUpperCase();
    const incomingHeaders = new Headers(init.headers);
    for (const [k, v] of Object.entries(getOutgoingTraceHeaders())) {
      if (!incomingHeaders.has(k)) incomingHeaders.set(k, v);
    }

    let safeTargetUrl: string;
    try {
      const parsed = input instanceof URL ? new URL(input.toString()) : new URL(input);
      parsed.username = "";
      parsed.password = "";
      parsed.search = "";
      parsed.hash = "";
      safeTargetUrl = parsed.toString();
    } catch {
      safeTargetUrl = sanitizeString(
        typeof input === "string" ? (input.split("?")[0] ?? input) : input.pathname,
      );
    }

    return this.measureDependency(
      {
        type: "http",
        target,
        operation: `${method} ${safeTargetUrl}`,
      },
      async () => {
        const response = await fetchImpl(input, { ...init, headers: incomingHeaders });
        return response;
      },
    );
  }
}

export function createLogger(options: LoggerOptions): StructuredLogger {
  return new StructuredLogger(options);
}
