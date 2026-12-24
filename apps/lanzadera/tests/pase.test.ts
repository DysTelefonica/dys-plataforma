import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearVerificadorPase, NINGUN_PERMISO } from "@dys/identidad";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type ClavesPase, cargarClaves, crearClaves } from "../src/server/pase-claves.js";
import {
  conBd,
  crearApp,
  fijarPermisos,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  ponerPersona,
  quitarPermisos,
  sesionDe,
} from "./helpers.js";

/** Ids de `config/aplicaciones.json`; 77 no está. */
const EXPEDIENTES = 19;
const CONDOR = 23;

let carpeta: string;
let claves: ClavesPase;
let app: FastifyInstance;
let ahora: Date;

beforeAll(async () => {
  carpeta = mkdtempSync(join(tmpdir(), "pase-"));
  await crearClaves(carpeta);
  claves = await cargarClaves(carpeta);
});
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));
beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00.900Z");
  await limpiarSuplantaciones();
  app = await crearApp(() => ahora, undefined, undefined, claves);
  await quitarPermisos(LUCIA);
});
afterEach(() => app.close());

const pedir = (aplicacion: string | undefined, cookie?: string) =>
  app.inject({
    url: "/api/interno/pase",
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(aplicacion ? { "x-puerta-aplicacion": aplicacion, "x-puerta-metodo": "GET" } : {}),
    },
  });

/** Lo que entiende una aplicación, con el verificador que usan de verdad. */
async function verificar(pase: unknown, aud: string) {
  const jwks = JSON.parse(readFileSync(join(carpeta, "jwks.json"), "utf8"));
  const r = await crearVerificadorPase({ jwks, aud, ahora: () => ahora }).verificar(String(pase));
  if (!r.ok) throw new Error(r.motivo);
  return r.pase;
}

const fichaDe = (correo: string) =>
  conBd(
    async (db) =>
      (
        await sql<{
          id: number;
          correousuario: string;
          nombre: string;
        }>`SELECT id, correousuario, nombre FROM lanzadera_legacy.tbusuariosaplicaciones
          WHERE correousuario = ${correo}`.execute(db)
      ).rows[0],
  );

describe("pase para una aplicación de negocio", () => {
  it("lleva los datos de la persona y sus siete permisos, y vale 60 segundos", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, {
      esusuariotecnico: "Sí",
      esusuariocalidadavisos: "sí",
      esusuarioeconomia: "No",
    });
    await ponerPersona(LUCIA, { usuariored: " T000001 " });
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await pedir("expedientes", cookie);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(res.headers["cache-control"]).toBe("no-store");

    const ficha = await fichaDe(LUCIA);
    const pase = await verificar(res.headers["x-lanzadera-pase"], "expedientes");
    const iat = Date.parse("2030-03-01T10:00:00Z") / 1000;
    expect(pase).toEqual({
      jti: expect.stringMatching(/^[0-9a-f-]{36}$/),
      iat,
      exp: iat + 60,
      aud: "expedientes",
      sub: ficha?.id,
      correo: ficha?.correousuario,
      usuario_red: "T000001",
      nombre: ficha?.nombre,
      admin_general: false,
      permisos: { ...NINGUN_PERMISO, EsUsuarioTecnico: true, EsUsuarioCalidadAvisos: true },
    });
  });

  it("no vale para otra aplicación ni cuando caduca", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const pase = (await pedir("expedientes", cookie)).headers["x-lanzadera-pase"];
    await expect(verificar(pase, "condor")).rejects.toThrow("claim_invalido:aud");
    ahora = new Date(ahora.getTime() + 66_000);
    await expect(verificar(pase, "expedientes")).rejects.toThrow("caducado");
  });

  it("sin matrícula va null; sin nombre, el correo; y un nombre largo se recorta", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const ver = async () =>
      verificar((await pedir("expedientes", cookie)).headers["x-lanzadera-pase"], "expedientes");
    await ponerPersona(LUCIA, { usuariored: "", nombre: null });
    expect(await ver()).toMatchObject({ usuario_red: null, nombre: LUCIA });
    await ponerPersona(LUCIA, { nombre: `${"n".repeat(199)}😀fin` });
    expect((await ver()).nombre).toBe("n".repeat(199));
  });

  it("la administradora general entra sin fila, con los siete permisos en falso", async () => {
    await quitarPermisos(MARTA);
    const { cookie } = await sesionDe(app, MARTA);
    const res = await pedir("condor", cookie);
    expect(await verificar(res.headers["x-lanzadera-pase"], "condor")).toMatchObject({
      admin_general: true,
      permisos: NINGUN_PERMISO,
    });
  });
});

describe("pase para servicios comunes", () => {
  it("lleva por aplicación solo los permisos activos, y nada de las que no están en el catálogo", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí", esusuariocalidad: "Sí" });
    await fijarPermisos(LUCIA, CONDOR, { esusuariosinacceso: "Sí" });
    await fijarPermisos(LUCIA, 77, { esusuarioadministrador: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const res = await pedir("servicios-comunes", cookie);
    const pase = await verificar(res.headers["x-lanzadera-pase"], "servicios-comunes");
    expect(pase.permisos).toBeUndefined();
    expect(Object.fromEntries(pase.permisos_por_aplicacion ?? [])).toEqual({
      expedientes: { ...NINGUN_PERMISO, EsUsuarioTecnico: true, EsUsuarioCalidad: true },
      condor: { ...NINGUN_PERMISO, EsUsuarioSinAcceso: true },
    });
  });

  it("sin permiso en ninguna aplicación del catálogo responde 403; la administradora general entra", async () => {
    await fijarPermisos(LUCIA, 77, { esusuarioadministrador: "Sí" });
    await fijarPermisos(LUCIA, CONDOR, { esusuariocalidadavisos: "Sí" });
    const lucia = await sesionDe(app, LUCIA);
    expect((await pedir("servicios-comunes", lucia.cookie)).statusCode).toBe(403);
    await quitarPermisos(MARTA);
    const marta = await sesionDe(app, MARTA);
    expect((await pedir("servicios-comunes", marta.cookie)).statusCode).toBe(204);
  });
});

describe("quién no recibe pase", () => {
  const sinPase = async (
    aplicacion: string | undefined,
    cookie: string | undefined,
    estado: number,
  ) => {
    const res = await pedir(aplicacion, cookie);
    expect(res.statusCode).toBe(estado);
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    expect(res.body).toBe("");
  };

  it("sin sesión, 401", () => sinPase("expedientes", undefined, 401));

  it.each([
    ["sin fila", null],
    [
      "con «sin acceso», aunque tenga otro permiso",
      { esusuariotecnico: "Sí", esusuariosinacceso: "Sí" },
    ],
    ["solo con avisos de calidad", { esusuariocalidadavisos: "Sí" }],
    ["con todo a «No»", { esusuariotecnico: "No" }],
  ] as [string, Record<string, string> | null][])("%s, 403", async (_caso, permisos) => {
    if (permisos) await fijarPermisos(LUCIA, EXPEDIENTES, permisos);
    const { cookie } = await sesionDe(app, LUCIA);
    await sinPase("expedientes", cookie, 403);
  });

  it("si se le quita el permiso, deja de recibirlo en la siguiente petición", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    expect((await pedir("expedientes", cookie)).statusCode).toBe(204);
    await quitarPermisos(LUCIA);
    await sinPase("expedientes", cookie, 403);
  });

  it("si se da de baja con la sesión abierta, 401 en la siguiente petición", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    await ponerPersona(LUCIA, { fechabaja: new Date("2030-01-01T00:00:00Z") });
    await sinPase("expedientes", cookie, 401);
  });

  it.each(["ver", "actuar"])("durante una suplantación en «%s», 403", async (modo) => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, MARTA);
    expect((await pedir("expedientes", cookie)).statusCode).toBe(204);
    const sujetoId = await conBd(
      async (db) =>
        (
          await db
            .selectFrom("usuarios")
            .select("id")
            .where("email", "=", LUCIA)
            .executeTakeFirstOrThrow()
        ).id,
    );
    const post = (url: string, payload: object) =>
      app.inject({ method: "POST", url, headers: { cookie }, payload });
    const inicio = await post("/api/suplantacion", {
      sujetoId,
      motivo: "Comprobar el pase",
      minutos: 15,
    });
    expect(inicio.statusCode).toBeLessThan(300);
    if (modo === "actuar") {
      const r = await post("/api/suplantacion/actuar", { motivo: "Comprobar el pase" });
      expect(r.statusCode).toBeLessThan(300);
    }
    await sinPase("expedientes", cookie, 403);
  });

  it.each([undefined, "desconocida", "Expedientes"])(
    "para una aplicación que no existe (%s), 400",
    async (aplicacion) => {
      const { cookie } = await sesionDe(app, MARTA);
      await sinPase(aplicacion, cookie, 400);
    },
  );

  it("sin claves la ruta no existe y lo demás funciona", async () => {
    await app.close();
    app = await crearApp(() => ahora);
    const { cookie } = await sesionDe(app, MARTA);
    const res = await pedir("expedientes", cookie);
    expect(res.statusCode).toBe(404);
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    expect((await app.inject({ url: "/api/me", headers: { cookie } })).statusCode).toBe(200);
  });
});
