import { join } from "node:path";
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

describe("ENTORNO_PRUEBAS", () => {
  it.each([
    [undefined, false],
    ["", false],
    [" ", false],
    ["0", false],
    ["1", true],
  ])("con %j, entornoPruebas es %j", (ENTORNO_PRUEBAS, esperado) => {
    expect(loadConfig({ NODE_ENV: "test", ENTORNO_PRUEBAS }).entornoPruebas).toBe(esperado);
  });

  it.each(["true", "sí", "2"])("con %j no arranca", async (ENTORNO_PRUEBAS) => {
    await expect(arrancar({ NODE_ENV: "test", ENTORNO_PRUEBAS })).rejects.toThrow(
      "ENTORNO_PRUEBAS",
    );
  });

  it("con «1» lo dice /api/me; con «0», la respuesta es la de siempre", async () => {
    const persona = { nombre: "Persona de desarrollo", rol: "administrador", tablero: true };
    for (const [ENTORNO_PRUEBAS, esperado] of [
      ["1", { ...persona, entornoPruebas: true }],
      ["0", persona],
    ] as const) {
      const app = await arrancar({ NODE_ENV: "test", ENTORNO_PRUEBAS });
      expect((await app.inject({ url: "/api/me" })).json()).toEqual(esperado);
      await app.close();
    }
  });
});

it("APP_DESPLIEGUE se recorta y vacío queda sin definir", () => {
  expect(loadConfig({ NODE_ENV: "test" }).despliegue).toBeUndefined();
  expect(loadConfig({ NODE_ENV: "test", APP_DESPLIEGUE: "   " }).despliegue).toBeUndefined();
  expect(
    loadConfig({ NODE_ENV: "test", APP_DESPLIEGUE: " 2026-12-30T10:00:00Z " }).despliegue,
  ).toBe("2026-12-30T10:00:00Z");
});

it("DATABASE_URL es opcional: se recorta y vacía queda sin definir", () => {
  const databaseUrl = (DATABASE_URL?: string) =>
    loadConfig({ NODE_ENV: "test", DATABASE_URL }).databaseUrl;
  expect(databaseUrl(" postgres://prueba.invalid/x ")).toBe("postgres://prueba.invalid/x");
  expect(databaseUrl("   ")).toBeUndefined();
  expect(databaseUrl()).toBeUndefined();
});

it("ANEXOS_ALMACEN y ANEXOS_FS_RAIZ van juntas, recortadas, o no va ninguna", () => {
  const carpeta = (ANEXOS_ALMACEN?: string, ANEXOS_FS_RAIZ?: string) =>
    loadConfig({ NODE_ENV: "test", ANEXOS_ALMACEN, ANEXOS_FS_RAIZ }).anexosCarpeta;
  expect(carpeta()).toBeUndefined();
  expect(carpeta(" ", " ")).toBeUndefined();
  expect(carpeta(" fs ", " /datos/anexos ")).toBe(join("/datos/anexos", "ANEXOS"));
  expect(() => carpeta("fs")).toThrow("ANEXOS_ALMACEN=fs necesita ANEXOS_FS_RAIZ");
  expect(() => carpeta("fs", "  ")).toThrow("ANEXOS_ALMACEN=fs necesita ANEXOS_FS_RAIZ");
  expect(() => carpeta(undefined, "/d")).toThrow("ANEXOS_FS_RAIZ sin ANEXOS_ALMACEN=fs");
  expect(() => carpeta("s3", "/d")).toThrow();
});

it("DIRECCION_UTE es opcional: se recorta, y sin ella se avisa una vez al arrancar, sin escribir su valor", async () => {
  const direccion = "Calle Inventada 5, 00000 Ciudad Prueba";
  for (const [DIRECCION_UTE, esperada] of [
    [undefined, undefined],
    ["", undefined],
    ["   ", undefined],
    [` ${direccion} `, direccion],
  ]) {
    const config = loadConfig({ NODE_ENV: "test", DIRECCION_UTE });
    expect(config.direccionUte).toBe(esperada);
    const lineas: string[] = [];
    const sink = { write: (linea: string) => void lineas.push(linea) };
    const opciones = { serviceName: "prueba", environment: "test", stdout: sink, stderr: sink };
    const app = await buildApp(config, { logger: createLogger({ ...opciones, level: "DEBUG" }) });
    await app.ready();
    await app.close();
    const avisos = lineas.filter((linea) => linea.includes("DIRECCION_UTE"));
    expect(avisos).toHaveLength(esperada ? 0 : 1);
    for (const aviso of avisos) expect(JSON.parse(aviso).log.level).toBe("WARN");
    expect(lineas.join("")).not.toContain("Inventada");
  }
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

it("loadDatabaseUrl exige la dirección de la base y no admite una en blanco", () => {
  expect(loadDatabaseUrl({ DATABASE_URL: " postgres://prueba.invalid/x " })).toBe(
    "postgres://prueba.invalid/x",
  );
  expect(() => loadDatabaseUrl({})).toThrow();
  expect(() => loadDatabaseUrl({ DATABASE_URL: "   " })).toThrow();
});
