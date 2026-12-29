import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
beforeEach(async () => {
  bd = await crearBd(true);
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    // Su propia conexión: la cierra la aplicación.
    db: createDb<Database>(bd.url, logger),
  });
});
afterEach(async () => {
  await app.close();
  await bd.cerrar();
});

const viendo = async (actor = "7", modo = "ver") => ({
  [CABECERA_PASE]: await firmarPase(claves, undefined, {
    suplantacion: { actor_id_lanzadera: actor, actor_nombre: "Persona Prueba09", modo },
  }),
});

const filas = async () =>
  (
    await sql<Record<string, unknown>>`SELECT * FROM noconformidades.auditoria ORDER BY id`.execute(
      bd.db,
    )
  ).rows;

const fila = (cambios: Record<string, unknown>) => ({
  id: expect.any(String),
  momento: expect.any(Date),
  actor_id: 7,
  sujeto_id: 42,
  modo: "ver",
  metodo: "GET",
  ruta: "/api/me",
  correlacion: expect.any(String),
  ...cambios,
});

it("anota a las dos personas, sin nombres, una vez y antes de atender la petición", async () => {
  let durante: unknown;
  app.get("/api/prueba", async () => {
    durante = await filas();
    return {};
  });
  const headers = await viendo();
  const res = await app.inject({ url: "/api/prueba?texto=algo", headers });
  const primera = fila({ ruta: "/api/prueba", correlacion: res.headers["x-correlation-id"] });
  expect(durante).toEqual([primera]);
  expect((await app.inject({ url: "/api/me", headers })).statusCode).toBe(200);
  expect((await app.inject({ method: "POST", url: "/api/me", headers })).statusCode).toBe(403);
  // La fila entera: no hay ninguna otra columna donde pueda ir un nombre.
  expect(await filas()).toEqual([primera, fila({}), fila({ metodo: "POST" })]);
});

it.each<[string, string, () => Promise<unknown>]>([
  ["no existe la tabla", "7", () => sql`DROP TABLE noconformidades.auditoria`.execute(bd.db)],
  ["el identificador no cabe en la columna", "9999999999", async () => {}],
])("si %s, responde 500 y no atiende la petición", async (_caso, actor, preparar) => {
  await preparar();
  let atendida = false;
  app.get("/api/prueba", async () => {
    atendida = true;
    return {};
  });
  const res = await app.inject({ url: "/api/prueba", headers: await viendo(actor) });
  expect([res.statusCode, res.json(), atendida]).toEqual([
    500,
    {
      error: expect.stringMatching(
        /^Se ha producido un error interno\. Identificador: [0-9a-f-]{36}$/,
      ),
    },
    false,
  ]);
});

it("actuando como otra persona también anota cada petición, con su modo", async () => {
  const headers = await viendo("7", "actuar");
  expect((await app.inject({ url: "/api/me", headers })).statusCode).toBe(200);
  expect((await app.inject({ method: "POST", url: "/api/me", headers })).statusCode).toBe(428);
  expect(await filas()).toEqual([
    fila({ modo: "actuar" }),
    fila({ modo: "actuar", metodo: "POST" }),
  ]);
});

it("un pase normal no deja filas", async () => {
  const normal = { [CABECERA_PASE]: await firmarPase(claves) };
  expect((await app.inject({ url: "/api/me", headers: normal })).statusCode).toBe(200);
  expect(await filas()).toEqual([]);
});

it("mirar los totales de la portada no se anota, y solo eso: cualquier otra forma, sí", async () => {
  const headers = await viendo();
  const res = await app.inject({ url: "/api/resumen", headers });
  expect(res.statusCode).toBe(200);
  expect(await filas()).toEqual([]);

  const otras: ["GET" | "HEAD" | "POST", string][] = [
    ["GET", "/api/resumen/"],
    ["GET", "/api/resumen/otra"],
    ["GET", "/api/resumenes"],
    ["GET", "/api/resumen?x=1"],
    ["GET", "/api/Resumen"],
    ["GET", "/api%2Fresumen"],
    ["GET", "/api/resume%6E"],
    ["HEAD", "/api/resumen"],
    ["POST", "/api/resumen"],
  ];
  for (const [indice, [method, url]] of otras.entries()) {
    await app.inject({ method, url, headers });
    expect([method, url, (await filas()).length]).toEqual([method, url, indice + 1]);
  }
});

it("sin permiso, los totales se rechazan también en «Ver como»", async () => {
  const suplantacion = {
    actor_id_lanzadera: "7",
    actor_nombre: "Persona Prueba09",
    modo: "ver",
  };
  const headers = { [CABECERA_PASE]: await firmarPase(claves, {}, { suplantacion }) };
  expect((await app.inject({ url: "/api/resumen", headers })).statusCode).toBe(403);
});
