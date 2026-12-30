import { createLogger } from "@dys/registro";
import { exportJWK } from "jose";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig, loadDatabaseUrl } from "../src/server/config.js";
import { crearClaves } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const arrancar = async (env: Record<string, string | undefined>) =>
  buildApp(loadConfig(env), { logger });

describe("sin las claves de la Lanzadera", () => {
  it.each([[undefined], ["production"], ["pruebas"], ["Development"], [""]])(
    "no arranca con NODE_ENV %j",
    async (NODE_ENV) => {
      await expect(arrancar({ NODE_ENV })).rejects.toThrow();
      await expect(arrancar({ NODE_ENV, LANZADERA_JWKS: " " })).rejects.toThrow();
    },
  );

  it.each(["development", "test"])("con NODE_ENV %s entra la persona simulada", async (entorno) => {
    const app = await arrancar({ NODE_ENV: entorno });
    const res = await app.inject({ url: "/api/me" });
    expect([res.statusCode, res.json()]).toEqual([
      200,
      { nombre: "Persona de desarrollo", rol: "administrador", tablero: true },
    ]);
    await app.close();
  });
});

it("APP_DESPLIEGUE se recorta y vacío queda sin definir", () => {
  expect(loadConfig({ NODE_ENV: "test" }).despliegue).toBeUndefined();
  expect(loadConfig({ NODE_ENV: "test", APP_DESPLIEGUE: "   " }).despliegue).toBeUndefined();
  expect(
    loadConfig({ NODE_ENV: "test", APP_DESPLIEGUE: " 2026-12-30T08:30:00Z " }).despliegue,
  ).toBe("2026-12-30T08:30:00Z");
});

it("DATABASE_URL es opcional al arrancar y obligatoria en loadDatabaseUrl", () => {
  expect(loadConfig({ NODE_ENV: "test" }).databaseUrl).toBeUndefined();
  expect(loadConfig({ NODE_ENV: "test", DATABASE_URL: "  " }).databaseUrl).toBeUndefined();
  expect(
    loadConfig({ NODE_ENV: "test", DATABASE_URL: " postgres://u@127.0.0.1/hps " }).databaseUrl,
  ).toBe("postgres://u@127.0.0.1/hps");
  expect(() => loadDatabaseUrl({})).toThrow();
  expect(loadDatabaseUrl({ DATABASE_URL: "postgres://u@127.0.0.1/hps" })).toBe(
    "postgres://u@127.0.0.1/hps",
  );
});

describe("con claves que no valen", () => {
  it("no arranca, tampoco en desarrollo, y no escribe la clave en el error", async () => {
    const { privateKey, jwks } = await crearClaves();
    const privada = { ...jwks.keys[0], ...(await exportJWK(privateKey)) };
    const casos = {
      "no es JSON": `{ ${privada.d}`,
      "sin keys": "{}",
      "keys vacía": '{"keys":[]}',
      privada: JSON.stringify({ keys: [privada] }),
      "sin kid": JSON.stringify({ keys: [{ ...jwks.keys[0], kid: undefined }] }),
      "otro tipo": JSON.stringify({ keys: [{ kty: "RSA", kid: "clave-1", n: "AQAB", e: "AQAB" }] }),
    };
    for (const [caso, LANZADERA_JWKS] of Object.entries(casos)) {
      for (const NODE_ENV of ["production", "development"]) {
        const error = await arrancar({ NODE_ENV, LANZADERA_JWKS }).then(
          () => undefined,
          (e: Error) => e,
        );
        expect(error, caso).toBeInstanceOf(Error);
        expect(String(error), caso).not.toContain(privada.d);
      }
    }
  });
});
