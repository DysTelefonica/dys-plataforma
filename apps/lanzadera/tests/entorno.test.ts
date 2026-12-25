import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig, loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { sembrar } from "../src/server/seed-datos.js";
import { meSchema } from "../src/shared/auth.js";
import { CREDENCIALES, LUCIA, SESSION_SECRET, sesionDe } from "./helpers.js";

const configurar = (extra: NodeJS.ProcessEnv) =>
  loadConfig({ DATABASE_URL: loadDatabaseUrl(), SESSION_SECRET, ...extra });

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function yo(extra: NodeJS.ProcessEnv) {
  const config = configurar(extra);
  const db = createDb(config.databaseUrl);
  await sembrar(db, CREDENCIALES);
  app = await buildApp({
    commit: "test",
    db,
    sessionSecret: SESSION_SECRET,
    entorno: config.entorno,
  });
  const headers = await sesionDe(app, LUCIA);
  return meSchema.parse((await app.inject({ url: "/api/me", headers })).json());
}

describe("configuración por entorno", () => {
  it("solo lleva dirección la aplicación que tiene versión web, y avisa del entorno de pruebas", async () => {
    const web = "https://expedientes.ejemplo.invalid/";
    const me = await yo({ APLICACIONES_WEB: ` expedientes = ${web} ,`, ENTORNO_PRUEBAS: "1" });
    expect(me.entornoPruebas).toBe(true);
    expect(me.aplicaciones.length).toBeGreaterThan(1);
    for (const a of me.aplicaciones) expect(a.url).toBe(a.clave === "expedientes" ? web : null);
  });

  it("detrás de la puerta, la dirección es una ruta de este mismo sitio", async () => {
    const me = await yo({ APLICACIONES_WEB: "expedientes=/expedientes/" });
    expect(me.aplicaciones.find((a) => a.clave === "expedientes")?.url).toBe("/expedientes/");
  });

  it("sin configurar, ninguna tiene dirección y no es un entorno de pruebas", async () => {
    const me = await yo({});
    expect(me.entornoPruebas).toBe(false);
    expect(me.aplicaciones.every((a) => a.url === null)).toBe(true);
  });

  it.each([
    ["una clave desconocida", "otra=https://a.test"],
    ["una clave repetida", "hps=https://a.test,hps=https://b.test"],
    ["un esquema que no es http", "hps=javascript:alert(1)"],
    ["una entrada sin dirección", "hps"],
    ["una ruta que lleva a otro sitio", "hps=//otro.invalid/"],
    ["una ruta sin barra final", "hps=/hps"],
    ["una ruta de varios tramos", "hps=/api/interno/"],
  ])("no arranca con %s", (_caso, valor) => {
    expect(() => configurar({ APLICACIONES_WEB: valor })).toThrow(/APLICACIONES_WEB/);
  });
});
