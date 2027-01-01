import { randomBytes } from "node:crypto";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.js";
import type { Identidad } from "../src/server/identidad/puerto.js";
import {
  createFastifyLogger,
  createKyselyLogHandler,
  createLogger,
  extractOrCreateTraceContext,
  getOutgoingTraceHeaders,
  REDACTED,
  redactHeaders,
  redactRecord,
  registerObservability,
  runWithTraceContext,
  type StructuredLogEvent,
  setTraceUser,
  userContextFromIdentity,
} from "../src/server/logging/index.js";

function createMemorySinks() {
  const stdoutLines: string[] = [];
  const stderrLines: string[] = [];
  return {
    stdoutLines,
    stderrLines,
    stdout: { write: (line: string) => stdoutLines.push(line) },
    stderr: { write: (line: string) => stderrLines.push(line) },
    allEvents(): StructuredLogEvent[] {
      return [...stdoutLines, ...stderrLines].map((line) => {
        // Every log entry must be strictly single-line JSON terminated by \n.
        expect(line.endsWith("\n")).toBe(true);
        const body = line.slice(0, -1);
        expect(body.includes("\n")).toBe(false);
        return JSON.parse(body) as StructuredLogEvent;
      });
    },
  };
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected item at index ${index}`);
  return item;
}

describe("structured logging (ECS JSON)", () => {
  it("event.code: sale con el código estable y no se copia a details; sin código la línea no cambia", () => {
    const sinks = createMemorySinks();
    const logger = createLogger({
      serviceName: "expedientes-web",
      environment: "test",
      stdout: sinks.stdout,
      stderr: sinks.stderr,
      now: () => new Date("2026-04-10T10:15:30.123Z"),
    });
    const log = createFastifyLogger(logger);

    log.error({ raiz: 7 }, "Fallo corriente");
    expect(sinks.stderrLines[0]).not.toContain('"code"');
    const [sinCodigo] = sinks.allEvents();
    expect(sinCodigo?.event).toEqual({
      category: "application",
      action: "app.log",
      outcome: "failure",
    });
    expect(sinCodigo?.details).toEqual({ raiz: 7 });

    log.error({ event_code: "e2e.entrega.fallida", raiz: 7 }, "Fallo con código");
    const conCodigo = sinks.allEvents()[1];
    expect(conCodigo?.event).toEqual({
      category: "application",
      action: "app.log",
      code: "e2e.entrega.fallida",
      outcome: "failure",
    });
    expect(conCodigo?.details).toEqual({ raiz: 7 });

    logger.error("x.y", "Código no válido", undefined, { code: "Con Espacios y datos 123" });
    expect(sinks.allEvents()[2]?.event).not.toHaveProperty("code");
  });

  it("emits single-line JSON with consistent ECS fields and respects log levels", () => {
    const sinks = createMemorySinks();
    const fixedDate = new Date("2026-04-10T10:15:30.123Z");
    const logger = createLogger({
      serviceName: "expedientes-web",
      environment: "pro",
      version: "abc1234",
      level: "INFO",
      stdout: sinks.stdout,
      stderr: sinks.stderr,
      now: () => fixedDate,
    });

    logger.debug("debug.suppressed", "Should not be emitted at INFO");
    logger.info("service.start", "Server started", {
      outcome: "success",
      duration_ms: 12.3456,
    });
    logger.error("service.fail", "Database unavailable", new Error("connection refused"));

    expect(sinks.stdoutLines).toHaveLength(1);
    expect(sinks.stderrLines).toHaveLength(1);

    const events = sinks.allEvents();
    const infoEvent = at(events, 0);
    const errorEvent = at(events, 1);

    expect(infoEvent["@timestamp"]).toBe("2026-04-10T10:15:30.123Z");
    expect(infoEvent.log.level).toBe("INFO");
    expect(infoEvent.service).toEqual({
      name: "expedientes-web",
      environment: "pro",
      version: "abc1234",
    });
    expect(infoEvent.correlation.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(infoEvent.event).toEqual({
      category: "application",
      action: "service.start",
      outcome: "success",
      duration_ms: 12.35,
      duration: 12_350_000,
    });
    expect(typeof infoEvent.event.duration_ms).toBe("number");

    expect(errorEvent.log.level).toBe("ERROR");
    expect(errorEvent.error?.type).toBe("Error");
    expect(errorEvent.error?.stack_trace).toContain("logging.test.ts");
    // El mensaje de un error puede llevar datos: no se registra.
    expect(sinks.stderrLines[0]).not.toContain("connection refused");
  });

  it("redacts secrets, credentials, JWTs, headers, and PII centrally", () => {
    const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NSJ9.signatureValue123";
    const circular: Record<string, unknown> = { safe: "ok" };
    circular.self = circular;

    const redacted = redactRecord({
      password: "NO-USAR-d43f1-xxxxxx",
      token: "NO-USAR-01146-xxxxxx",
      email: "user@example.test",
      nested: {
        apiKey: "NO-USAR-457b9-xxxxxx",
        authHeader: `Bearer ${jwt}`,
        dsn: "postgres://admin:NO-USAR-b66e8-xxxxxx@db.invalid:5432/expedientes",
      },
      circular,
    });

    expect(redacted).toBeDefined();
    if (!redacted) throw new Error("Expected redacted record");

    expect(redacted.password).toBe(REDACTED);
    expect(redacted.token).toBe(REDACTED);
    expect(redacted.email).toBe(REDACTED);
    const nested = redacted.nested as Record<string, unknown>;
    expect(nested.apiKey).toBe(REDACTED);
    expect(nested.authHeader).toBe("Bearer [REDACTED]");
    expect(nested.dsn).toBe("postgres://[REDACTED]@db.invalid:5432/expedientes");
    const redactedCircular = redacted.circular as Record<string, unknown>;
    expect(redactedCircular.self).toBe("[Circular]");

    const headers = redactHeaders({
      authorization: `Bearer ${jwt}`,
      cookie: "sid=abc123",
      "x-correlation-id": "50000000-0000-4000-8000-000000000000",
    });
    expect(headers.authorization).toBe(REDACTED);
    expect(headers.cookie).toBe(REDACTED);
    expect(headers["x-correlation-id"]).toBe("50000000-0000-4000-8000-000000000000");
  });

  it("propagates correlation.id end-to-end across Fastify lifecycle, dependencies, audit, and errors", async () => {
    const sinks = createMemorySinks();
    const logger = createLogger({
      serviceName: "expedientes-web",
      environment: "pre",
      level: "INFO",
      stdout: sinks.stdout,
      stderr: sinks.stderr,
    });

    const app = Fastify({ logger: false });
    registerObservability(app, logger);

    const mockIdentity: Identidad = {
      usuarioId: "3",
      nombre: "Tramitadora 01",
      perfil: "Tramitación",
      esAdmin: false,
      idLanzadera: 103,
      usuarioRed: "tramitadora01",
      suplantacion: {
        actor: { id: "1", nombre: "Administradora 01" },
        sujeto: { id: "3", nombre: "Tramitadora 01" },
        motivo: "Soporte expediente",
        finPrevisto: new Date("2026-04-10T12:00:00Z"),
        modo: "actuar",
      },
    };

    app.addHook("onRequest", async (request) => {
      request.identidad = mockIdentity;
      setTraceUser(userContextFromIdentity(mockIdentity));
    });

    app.get("/api/test-ok", async () => {
      const outgoing = getOutgoingTraceHeaders();
      await app.observability.measureDependency(
        { type: "service", target: "e2e-gateway", operation: "notify" },
        async () => outgoing,
      );
      app.observability.audit({
        action: "expediente.update",
        outcome: "success",
        resource: { type: "expediente", id: "42" },
        details: { changed_fields: 2, password: "must-be-redacted" },
      });
      return { outgoing };
    });

    app.get("/api/test-boom", async () => {
      const err = new Error("Upstream timeout") as Error & { code: string };
      err.code = "ETIMEDOUT";
      throw err;
    });

    const okRes = await app.inject({
      method: "GET",
      url: "/api/test-ok",
      headers: { "x-correlation-id": "10000000-0000-4000-8000-000000000000" },
    });

    expect(okRes.statusCode).toBe(200);
    expect(okRes.headers["x-correlation-id"]).toBe("10000000-0000-4000-8000-000000000000");
    const okBody = okRes.json<{ outgoing: Record<string, string> }>();
    expect(okBody.outgoing["X-Correlation-ID"]).toBe("10000000-0000-4000-8000-000000000000");
    expect(okBody.outgoing["X-Trace-ID"]).toBeTruthy();

    const boomRes = await app.inject({
      method: "GET",
      url: "/api/test-boom",
      headers: { "x-correlation-id": "20000000-0000-4000-8000-000000000000" },
    });
    expect(boomRes.statusCode).toBe(500);
    expect(boomRes.headers["x-correlation-id"]).toBe("20000000-0000-4000-8000-000000000000");

    const events = sinks.allEvents();
    const okEvents = events.filter(
      (e) => e.correlation.id === "10000000-0000-4000-8000-000000000000",
    );
    expect(okEvents.map((e) => e.event.action)).toEqual([
      "request.start",
      "dependency.call",
      "expediente.update",
      "request.end",
    ]);

    const startEvent = at(okEvents, 0);
    const depEvent = at(okEvents, 1);
    const auditEvent = at(okEvents, 2);

    expect(auditEvent.event.category).toBe("audit");
    expect(auditEvent.resource).toEqual({ type: "expediente", id: "42" });
    expect(auditEvent.user).toEqual({
      id: "3",
      roles: ["Tramitación"],
      actor_id: "1",
      impersonation_mode: "actuar",
    });
    expect(auditEvent.details?.password).toBe(REDACTED);

    expect(depEvent.dependency).toEqual({
      type: "service",
      target: "e2e-gateway",
      operation: "notify",
    });
    expect(typeof depEvent.event.duration_ms).toBe("number");
    expect(depEvent.span?.id).not.toBe(startEvent.span?.id);

    const errEvents = events.filter(
      (e) => e.correlation.id === "20000000-0000-4000-8000-000000000000",
    );
    const errLog = errEvents.find((e) => e.event.action === "error");
    expect(errLog?.log.level).toBe("ERROR");
    expect(errLog?.error?.code).toBe("ETIMEDOUT");
    expect(JSON.stringify(events)).not.toContain("Upstream timeout");
    expect(JSON.stringify(events)).not.toMatch(/(Tramitadora|Administradora) 01/);
    expect(errLog?.correlation.id).toBe("20000000-0000-4000-8000-000000000000");

    await app.close();
  });

  it("propagates headers in tracedFetch and records dependency latency", async () => {
    const sinks = createMemorySinks();
    const logger = createLogger({
      serviceName: "expedientes-web",
      environment: "pro",
      stdout: sinks.stdout,
      stderr: sinks.stderr,
    });

    let capturedHeaders: Headers | undefined;
    const fakeFetch: typeof fetch = async (_input, init) => {
      capturedHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const ctx = extractOrCreateTraceContext({
      "x-correlation-id": "30000000-0000-4000-8000-000000000000",
    });
    await runWithTraceContext(ctx, async () => {
      const res = await logger.tracedFetch(
        "lanzadera",
        "https://lanzadera.invalid/api/session?token=secret",
        { method: "POST" },
        fakeFetch,
      );
      expect(res.status).toBe(200);
    });

    expect(capturedHeaders?.get("x-correlation-id")).toBe("30000000-0000-4000-8000-000000000000");
    expect(capturedHeaders?.get("x-trace-id")).toBe(ctx.trace_id);
    const depEvent = at(sinks.allEvents(), 0);
    expect(depEvent.event.action).toBe("dependency.call");
    expect(depEvent.dependency).toEqual({
      type: "http",
      target: "lanzadera",
      operation: "POST https://lanzadera.invalid/api/session",
    });
    expect(typeof depEvent.event.duration_ms).toBe("number");
  });

  it("logs Kysely slow queries at WARN and DB errors at ERROR with correlation.id", () => {
    const sinks = createMemorySinks();
    const logger = createLogger({
      serviceName: "expedientes-web",
      environment: "pro",
      level: "INFO",
      stdout: sinks.stdout,
      stderr: sinks.stderr,
    });
    const handler = createKyselyLogHandler(logger, 100);
    const ctx = extractOrCreateTraceContext({
      "x-correlation-id": "40000000-0000-4000-8000-000000000000",
    });

    runWithTraceContext(ctx, () => {
      handler({
        level: "query",
        queryDurationMillis: 25,
        query: { sql: "SELECT 1", parameters: [], query: {} as never, queryId: { queryId: "q1" } },
      });
      handler({
        level: "query",
        queryDurationMillis: 245.67,
        query: {
          sql: "SELECT * FROM expedientes_legacy.tbexpedientes",
          parameters: [],
          query: {} as never,
          queryId: { queryId: "q2" },
        },
      });
      handler({
        level: "error",
        queryDurationMillis: 12.4,
        error: Object.assign(new Error("deadlock detected"), { code: "40P01" }),
        query: {
          sql: "UPDATE expedientes_legacy.tbexpedientes SET titulo = $1",
          parameters: ["x"],
          query: {} as never,
          queryId: { queryId: "q3" },
        },
      });
    });

    const events = sinks.allEvents();
    expect(events).toHaveLength(2);
    const slowEvent = at(events, 0);
    const errEvent = at(events, 1);

    expect(slowEvent.log.level).toBe("WARN");
    expect(slowEvent.correlation.id).toBe("40000000-0000-4000-8000-000000000000");
    expect(slowEvent.event.duration_ms).toBe(245.67);
    expect(slowEvent.details?.slow_query).toBe(true);

    expect(errEvent.log.level).toBe("ERROR");
    expect(errEvent.error?.code).toBe("40P01");
    expect(errEvent.correlation.id).toBe("40000000-0000-4000-8000-000000000000");
  });

  it("loads logging configuration defaults and overrides safely", () => {
    const cfg = loadConfig({
      DATABASE_URL: "postgres://user:pass@localhost:5432/db",
      SESSION_SECRET: randomBytes(32).toString("hex"),
      NODE_ENV: "production",
      LANZADERA_JWKS: '{"keys":[{}]}',
    });
    expect(cfg.logLevel).toBe("INFO");
    expect(cfg.serviceName).toBe("expedientes-web");
    expect(cfg.serviceEnv).toBe("pro");
    expect(cfg.slowQueryThresholdMs).toBe(200);
  });

  it("redacts camelCase/compound secret and PII keys, inline emails, line separators, and URL credentials in tracedFetch", async () => {
    const redacted = redactRecord({
      privateKey: "pem-secret",
      sessionId: "sess-123",
      creditCard: "4111-1111-1111-1111",
      cardNumber: "4111-1111-1111-1111",
      userEmail: "alice@example.test",
      correo_electronico: "bob@example.test",
      telefono_movil: "+34600111222",
      user_dni: "12345678A",
      note: "Contact alice@example.test\u2028for details",
    });

    expect(redacted?.privateKey).toBe(REDACTED);
    expect(redacted?.sessionId).toBe(REDACTED);
    expect(redacted?.creditCard).toBe(REDACTED);
    expect(redacted?.cardNumber).toBe(REDACTED);
    expect(redacted?.userEmail).toBe(REDACTED);
    expect(redacted?.correo_electronico).toBe(REDACTED);
    expect(redacted?.telefono_movil).toBe(REDACTED);
    expect(redacted?.user_dni).toBe(REDACTED);
    expect(String(redacted?.note)).not.toContain("alice@example.test");
    expect(String(redacted?.note)).not.toContain("\u2028");

    const sinks = createMemorySinks();
    const logger = createLogger({
      serviceName: "expedientes-web",
      environment: "pro",
      stdout: sinks.stdout,
      stderr: sinks.stderr,
    });
    await logger.tracedFetch(
      "ext",
      "https://svcuser:NO-USAR-6eac1-xxxxxx@api.invalid/v1/items?token=abc",
      { method: "GET" },
      async () => new Response("ok", { status: 200 }),
    );
    const depEvent = at(sinks.allEvents(), 0);
    expect(depEvent.dependency?.operation).toBe("GET https://api.invalid/v1/items");
    expect(depEvent.dependency?.operation).not.toContain("supersecret");
  });
});
