import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.js";

const BASE: NodeJS.ProcessEnv = {
  DATABASE_URL: "postgres://x",
  SESSION_SECRET: "a".repeat(32),
};

describe("COOKIE_SEGURA", () => {
  it("en producción real es true por defecto, incluso sin TRUST_PROXY", () => {
    const cfg = loadConfig({ ...BASE, NODE_ENV: "production" });
    expect(cfg.trustProxy).toBe(false);
    expect(cfg.cookieSegura).toBe(true);
  });

  it("en desarrollo, pruebas o ENTORNO_PRUEBAS=1 es false por defecto", () => {
    expect(loadConfig({ ...BASE, NODE_ENV: "development" }).cookieSegura).toBe(false);
    expect(loadConfig({ ...BASE, NODE_ENV: "test" }).cookieSegura).toBe(false);
    expect(loadConfig({ ...BASE, NODE_ENV: "production", ENTORNO_PRUEBAS: "1" }).cookieSegura).toBe(
      false,
    );
  });

  it("respeta COOKIE_SEGURA=0 y COOKIE_SEGURA=1 explícitos y rechaza otros valores", () => {
    expect(loadConfig({ ...BASE, NODE_ENV: "production", COOKIE_SEGURA: "0" }).cookieSegura).toBe(
      false,
    );
    expect(loadConfig({ ...BASE, NODE_ENV: "development", COOKIE_SEGURA: "1" }).cookieSegura).toBe(
      true,
    );
    expect(() => loadConfig({ ...BASE, COOKIE_SEGURA: "si" })).toThrow();
  });
});
