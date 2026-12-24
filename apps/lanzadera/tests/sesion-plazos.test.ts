import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.js";
import { cargarClaves, crearClaves } from "../src/server/pase-claves.js";
import {
  conBd,
  crearApp,
  fijarPermisos,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  SESSION_SECRET,
  sesionDe,
} from "./helpers.js";

const INICIO = new Date("2030-03-01T08:00:00Z").getTime();

let app: FastifyInstance;
let ahora: Date;
const enMinuto = (m: number, s = 0) => {
  ahora = new Date(INICIO + m * 60_000 + s * 1000);
};
const pedir = async (cookie: string, headers: Record<string, string> = {}, url = "/api/me") =>
  (await app.inject({ url, headers: { cookie, ...headers } })).statusCode;
const DE_FONDO = { "x-peticion-de-fondo": "1" };
const marca = () =>
  conBd(
    async (db) =>
      (await db.selectFrom("sesiones").select("ultima_actividad").executeTakeFirstOrThrow())
        .ultima_actividad,
  );

beforeEach(async () => {
  enMinuto(0);
  await limpiarSuplantaciones();
  app = await crearApp(() => ahora);
});
afterEach(() => app.close());

describe("caducidad de la sesión", () => {
  it("sin actividad vale hasta justo antes de los 60 minutos", async () => {
    const { cookie: una } = await sesionDe(app, LUCIA);
    enMinuto(59, 59);
    expect(await pedir(una)).toBe(200);
    // Esa petición cuenta como actividad: vuelve a empezar el plazo.
    enMinuto(119, 58);
    expect(await pedir(una)).toBe(200);
    enMinuto(179, 58);
    expect(await pedir(una)).toBe(401);
  });

  it("la actividad no alarga el máximo de 8 horas", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    for (let m = 30; m < 480; m += 30) {
      enMinuto(m);
      expect(await pedir(cookie)).toBe(200);
    }
    enMinuto(479, 59);
    expect(await pedir(cookie)).toBe(200);
    enMinuto(480);
    expect(await pedir(cookie)).toBe(401);
  });

  it("las peticiones de fondo responden, pero no alargan la sesión", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    for (let m = 1; m < 60; m += 1) {
      enMinuto(m);
      expect(await pedir(cookie, DE_FONDO, "/api/avisos")).toBe(200);
    }
    enMinuto(60);
    expect(await pedir(cookie, DE_FONDO, "/api/avisos")).toBe(401);
    expect(await pedir(cookie)).toBe(401);
  });

  it("no escribe en cada petición: renueva la marca cuando han pasado 5 minutos", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    enMinuto(4, 59);
    await pedir(cookie);
    expect((await marca()).getTime()).toBe(INICIO);
    enMinuto(5);
    await pedir(cookie);
    expect((await marca()).getTime()).toBe(INICIO + 5 * 60_000);
  });

  it("los plazos se cambian con la configuración", async () => {
    await app.close();
    app = await crearApp(() => ahora, undefined, undefined, undefined, {
      inactividadMs: 20 * 60_000,
      maximoMs: 30 * 60_000,
    });
    const { cookie } = await sesionDe(app, LUCIA);
    enMinuto(19);
    expect(await pedir(cookie)).toBe(200);
    enMinuto(30);
    expect(await pedir(cookie)).toBe(401);
    const { cookie: otra } = await sesionDe(app, LUCIA);
    enMinuto(50);
    expect(await pedir(otra)).toBe(401);
  });

  it("al entrar se borran las sesiones caducadas por inactividad, y no las vigentes", async () => {
    await sesionDe(app, LUCIA);
    enMinuto(30);
    const { cookie: vigente } = await sesionDe(app, LUCIA);
    enMinuto(61);
    await sesionDe(app, MARTA);
    expect(await conBd((db) => db.selectFrom("sesiones").select("id").execute())).toHaveLength(2);
    expect(await pedir(vigente)).toBe(200);
  });
});

it("lo que la puerta pregunta cuenta como actividad, salvo lo que la aplicación marca de fondo", async () => {
  const carpeta = mkdtempSync(join(tmpdir(), "pase-"));
  try {
    await crearClaves(carpeta);
    await app.close();
    app = await crearApp(() => ahora, undefined, undefined, await cargarClaves(carpeta));
    await fijarPermisos(LUCIA, 19, { esusuariotecnico: "Sí" });
    const { cookie } = await sesionDe(app, LUCIA);
    const puerta = (extra = {}) =>
      pedir(cookie, { "x-puerta-aplicacion": "expedientes", ...extra }, "/api/interno/pase");
    enMinuto(50);
    expect(await puerta()).toBe(204);
    enMinuto(100);
    expect(await puerta(DE_FONDO)).toBe(204);
    enMinuto(110);
    expect(await puerta()).toBe(401);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

describe("configuración", () => {
  const plazos = (extra: Record<string, string> = {}) =>
    loadConfig({ DATABASE_URL: "postgres://x", SESSION_SECRET, ...extra }).plazosSesion;

  it("por defecto, 60 minutos y 8 horas", () => {
    expect(plazos()).toEqual({ inactividadMs: 3_600_000, maximoMs: 28_800_000 });
    expect(plazos({ SESION_INACTIVIDAD_MINUTOS: "30", SESION_MAXIMO_MINUTOS: "600" })).toEqual({
      inactividadMs: 1_800_000,
      maximoMs: 36_000_000,
    });
  });

  it.each([
    { SESION_INACTIVIDAD_MINUTOS: "14" },
    { SESION_INACTIVIDAD_MINUTOS: "" },
    { SESION_INACTIVIDAD_MINUTOS: "una hora" },
    { SESION_MAXIMO_MINUTOS: "1441" },
    { SESION_INACTIVIDAD_MINUTOS: "61", SESION_MAXIMO_MINUTOS: "60" },
  ])("no arranca con %o", (extra) => {
    expect(() => plazos(extra as Record<string, string>)).toThrow();
  });
});
