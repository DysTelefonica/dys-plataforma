import { readFileSync } from "node:fs";
import Fastify from "fastify";
import { afterAll, expect, it } from "vitest";
import { createLogger } from "../index.js";

const validator = Fastify({
  ajv: { customOptions: { coerceTypes: false, removeAdditional: false, useDefaults: false } },
});
afterAll(() => validator.close());

function sample(ip = "192.0.2.7", duration = 12.34) {
  const lines: string[] = [];
  const sink = { write: (line: string) => void lines.push(line) };
  const logger = createLogger({
    serviceName: "test",
    environment: "test",
    stdout: sink,
    stderr: sink,
  });
  logger.emit("INFO", "request.end", "GET /test", {
    category: "http",
    outcome: "success",
    duration_ms: duration,
    client: { ip },
    http: { request: { method: "GET", route: "/test" }, response: { status_code: 200 } },
  });
  logger.audit({ action: "test.read", resource: { type: "test", id: "7" }, outcome: "success" });
  logger.emit("WARN", "test", "test", { details: { password: "test-secret" } });
  logger.error("test.error", "test", new Error("test"));
  logger.emit("INFO", "test.call", "test", {
    category: "dependency",
    dependency: { type: "service", target: "test", operation: "read" },
    outcome: "success",
    duration_ms: 0,
  });
  expect(lines).toHaveLength(5);
  return lines.map((line) => {
    expect(line.split("\n")).toHaveLength(2);
    expect(line).not.toContain("test-secret");
    return JSON.parse(line);
  });
}

it("versiona el evento y conserva la IP y los milisegundos junto a los nanosegundos", () => {
  expect(sample()[0]).toMatchObject({
    dys: { schema_version: 1 },
    ecs: { version: "8.17.0" },
    client: { ip: "192.0.2.7" },
    event: { duration_ms: 12.34, duration: 12340000 },
  });
});

it("valida las cinco categorÃ­as sin convertir tipos ni completar campos ausentes", async () => {
  const body = JSON.parse(
    readFileSync(new URL("../../event.schema.json", import.meta.url), "utf8"),
  );
  validator.post("/", { schema: { body } }, async () => "ok");
  const check = async (payload: object) =>
    (await validator.inject({ method: "POST", url: "/", payload })).statusCode;
  const events = sample();
  for (const event of events) expect(await check(event)).toBe(200);
  const [http, audit] = events;
  for (const invalid of [
    { ...http, dys: { schema_version: 2 } },
    { ...http, correlation: undefined },
    { ...http, event: { ...http.event, duration: "12340000" } },
    { ...http, http: undefined },
    { ...http, client: { ip: "192.0.2.7, 192.0.2.8" } },
    { ...audit, resource: undefined },
  ])
    expect(await check(invalid)).toBe(400);
});

it("conserva IPv6 y la duración cero en ambas unidades", () => {
  expect(sample("2001:db8::7", 0)[0]).toMatchObject({
    client: { ip: "2001:db8::7" },
    event: { duration_ms: 0, duration: 0 },
  });
});
