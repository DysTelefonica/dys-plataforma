import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger, registerObservability } from "@dys/registro";
import Fastify, { type FastifyInstance } from "fastify";
import {
  type DatabaseConnection,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from "kysely";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import type { Database } from "../src/server/db.js";
import { registrarTablero } from "../src/server/rutas-tareas.js";
import { entorno } from "./ayudas.js";

const aplicaciones = loadConfig(entorno()).aplicaciones;
const secreto = "secreto-de-prueba-0123456789-abcdefgh";
const pendientes: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(pendientes.splice(0).map((app) => app.close()));
});

function base() {
  const consultar = vi.fn(async (): Promise<DatabaseConnection> => {
    throw new Error("Consulta no disponible.");
  });
  const db = new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () =>
        new (class extends DummyDriver {
          override acquireConnection = consultar;
        })(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  return { db, consultar };
}

async function abrir(webRoot?: string, aceptar = false) {
  const { db, consultar } = base();
  const app = await buildApp(loadConfig(entorno({ DESARROLLO_JWT_SECRET: secreto })), {
    db,
    webRoot,
    maquinas: {
      cifrar: async () => "relleno",
      verificar: async () => aceptar,
      limites: {
        ip: { max: 1, ventanaMs: 60000 },
        cliente: { max: 10, ventanaMs: 60000 },
        trabajoIp: { max: 10, ventanaMs: 60000 },
        confianzaMs: 60000,
        maxClaves: 20,
      },
    },
  });
  pendientes.push(app);
  return { app, consultar };
}

const token = { client_id: "ia-prueba", client_secret: "secreto-de-prueba" };

describe("peticiones de token", () => {
  it.each(["cross-site", "same-site", "none"])(
    "sitio %s: 403 sin consumir un intento",
    async (sitio) => {
      const { app, consultar } = await abrir();
      const r = await app.inject({
        method: "POST",
        url: "/api/token",
        headers: { "sec-fetch-site": sitio },
        payload: token,
      });
      expect([r.statusCode, r.json()]).toEqual([
        403,
        { error: "Petición rechazada: viene de otro sitio." },
      ]);
      expect(consultar).not.toHaveBeenCalled();
      const siguiente = await app.inject({ method: "POST", url: "/api/token", payload: {} });
      expect(siguiente.statusCode).toBe(400);
      expect(consultar).not.toHaveBeenCalled();
    },
  );

  it.each(["text/plain", "application/xml", ""])(
    "tipo %s: 415 sin consumir un intento",
    async (tipo) => {
      const { app, consultar } = await abrir();
      const r = await app.inject({
        method: "POST",
        url: "/api/token",
        headers: tipo ? { "content-type": tipo } : {},
        ...(tipo ? { payload: "{}" } : {}),
      });
      expect([r.statusCode, r.json()]).toEqual([415, { error: "Tipo de contenido no admitido." }]);
      expect(consultar).not.toHaveBeenCalled();
      expect(
        (await app.inject({ method: "POST", url: "/api/token", payload: {} })).statusCode,
      ).toBe(400);
    },
  );

  it.each([undefined, "same-origin"])("admite JSON con sitio %s", async (sitio) => {
    const { app, consultar } = await abrir();
    const r = await app.inject({
      method: "POST",
      url: "/api/token",
      headers: {
        "content-type": "APPLICATION/JSON; charset=UTF-8",
        ...(sitio && { "sec-fetch-site": sitio }),
      },
      payload: JSON.stringify({}),
    });
    expect([r.statusCode, r.json()]).toEqual([
      400,
      { error: "Petición no válida: client_id, client_secret." },
    ]);
    expect(consultar).not.toHaveBeenCalled();
  });
});

it.each([undefined, "same-origin"])("entrega el token con sitio %s", async (sitio) => {
  const { app, consultar } = await abrir(undefined, true);
  const conexion = await new DummyDriver().acquireConnection();
  consultar.mockResolvedValue({
    executeQuery: async <R>() => ({
      rows: [
        {
          client_id: "ia-prueba",
          nombre: "Cliente de prueba",
          secreto_hash: "relleno",
          alcances: ["leer"],
          version_secreto: 1,
          secreto_caduca_en: new Date(Date.now() + 60_000),
          revocado_en: null,
        },
      ] as R[],
    }),
    streamQuery: conexion.streamQuery,
  });
  const r = await app.inject({
    method: "POST",
    url: "/api/token",
    payload: token,
    headers: sitio ? { "sec-fetch-site": sitio } : {},
  });
  expect(r.statusCode).toBe(200);
  expect(r.json()).toEqual({
    access_token: expect.any(String),
    token_type: "Bearer",
    expires_in: 900,
  });
  expect(r.headers["cache-control"]).toBe("no-store");
  expect(consultar).toHaveBeenCalledTimes(1);
});

describe("respuestas de entrada", () => {
  it.each(["/api/token", "/api/catalogos/alfa/respuestas/INV-001", "/api/tareas"])(
    "JSON incompleto en %s",
    async (url) => {
      const { app, consultar } = await abrir();
      const r = await app.inject({
        method: url.includes("respuestas") ? "PUT" : "POST",
        url,
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        payload: "{",
      });
      expect([r.statusCode, r.json()]).toEqual([400, { error: "Petición no válida." }]);
      expect(consultar).not.toHaveBeenCalled();
    },
  );
  it("el catálogo responde con texto fijo para un tipo no admitido", async () => {
    const { app } = await abrir();
    const r = await app.inject({
      method: "PUT",
      url: "/api/catalogos/alfa/respuestas/INV-001",
      headers: { "content-type": "application/xml", "sec-fetch-site": "same-origin" },
      payload: "<texto/>",
    });
    expect([r.statusCode, r.json()]).toEqual([415, { error: "Tipo de contenido no admitido." }]);
  });
});

describe("rutas de la aplicación", () => {
  it("registra nuevas rutas solo en la API", async () => {
    const { app } = await abrir();
    expect(() => app.get("/otra", async () => ({}))).toThrow("Ruta fuera de /api");
    expect(() => app.get("/api/otra", async () => ({}))).not.toThrow();
  });
  it("la página se sirve fuera de la API y las descargas siguen disponibles", async () => {
    const carpeta = await mkdtemp(join(tmpdir(), "servicios-pagina-"));
    await writeFile(join(carpeta, "index.html"), "<!doctype html><title>Prueba</title>");
    const { app } = await abrir(carpeta);
    expect((await app.inject({ url: "/catalogo/alfa" })).body).toContain("<title>Prueba</title>");
    const api = await app.inject({ url: "/api?consulta=1" });
    expect(api.statusCode).toBe(404);
    expect(api.body).not.toContain("<title>Prueba</title>");
    expect((await app.inject({ url: "/descargas/otro" })).statusCode).toBe(404);
  });
});

describe("permisos de operaciones del tablero", () => {
  it.each([
    [
      "POST",
      "/api/tareas/1/vinculos",
      { tipo: "issue", numero: 1, ronda: 1, motivo: "Registro de prueba." },
      403,
      0,
    ],
    ["PUT", "/api/tareas/1/personas", { solicitantes: ["Persona Prueba01"] }, 403, 0],
    ["POST", "/api/tareas/1/vinculos", { tipo: "issue", numero: 1 }, 500, 1],
    ["PUT", "/api/tareas/1/personas", { resolutores: ["Persona Prueba01"] }, 500, 1],
  ] as const)(
    "%s %s comprueba el permiso de %j",
    async (method, url, payload, estado, consultas) => {
      const { db, consultar } = base();
      const app = Fastify();
      registerObservability(
        app,
        createLogger({ serviceName: "prueba", environment: "test", enabled: false }),
      );
      pendientes.push(app);
      app.decorateRequest("identidad", null);
      app.decorateRequest("maquina", null);
      app.addHook("onRequest", async (r) => {
        r.identidad = {
          usuarioId: "maquina:ia-prueba",
          nombre: "Cliente de prueba",
          adminGeneral: false,
          permisosPorAplicacion: {},
        };
        r.maquina = {
          clientId: "ia-prueba",
          autor: "Cliente de prueba",
          alcances: ["actualizar"],
          nombre: "Cliente de prueba",
          secretoCaducaEn: new Date("2027-01-01"),
        };
      });
      await registrarTablero({
        app,
        db,
        aplicaciones,
        ahora: () => new Date(),
        leerVersion: async () => null,
        almacen: undefined,
      });
      const r = await app.inject({ method, url, payload });
      expect(r.statusCode).toBe(estado);
      if (estado === 403) expect(r.json()).toEqual({ error: "No tienes permiso para hacer esto." });
      expect(consultar).toHaveBeenCalledTimes(consultas);
    },
  );
});
