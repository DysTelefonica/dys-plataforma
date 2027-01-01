import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { type ClavesPase, cargarClaves, crearClaves } from "../src/server/pase-claves.js";
import {
  abrirAplicacion,
  conBd,
  fijarPermisos,
  IVAN,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  ponerPersona,
  quitarPermisos,
  sesionDe,
} from "./helpers.js";
import { CONTRASENA, crearAppConTokens, todoElEsquema } from "./tokens-ayudas.js";

/* Expedientes tiene versión web en estas pruebas; Riesgos sigue en Access. */
const EXPEDIENTES = 19;
const RIESGOS = 5;
const INICIO = new Date("2030-03-01T08:00:00Z").getTime();

let carpeta: string;
let claves: ClavesPase;
let app: FastifyInstance;
let ahora: Date;
let admin: string;
let personas: Map<string, { id: number; nombre: string }>;

const enMinuto = (m: number, s = 0) => {
  ahora = new Date(INICIO + m * 60_000 + s * 1000);
  return ahora.toISOString();
};
const cookieDe = async (correo: string) => (await sesionDe(app, correo)).cookie;
const pedir = (cookie: string | undefined, id: number | string = EXPEDIENTES) =>
  app.inject({ url: `/api/admin/aplicaciones/${id}/uso`, headers: cookie ? { cookie } : {} });
/** Lo que ve quien administra: exactamente estas personas, en este orden. */
const esperar = async (...lista: unknown[]) => {
  const res = await pedir(admin);
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers["cache-control"]).toBe("no-store");
  expect(res.json()).toEqual({ estado: "web", personas: lista });
};
const fila = (correo: string, ultimaEntrada: string, suplantacion: unknown = null) => ({
  nombre: personas.get(correo)?.nombre,
  correo,
  ultimaEntrada,
  suplantacion,
});
const abrir = async (cookie: string, estado = 204, metodo = "GET", aplicacion = "expedientes") =>
  expect((await abrirAplicacion(app, cookie, aplicacion, metodo)).statusCode).toBe(estado);
const post = async (cookie: string, url: string, payload: object = {}) => {
  const res = await app.inject({ method: "POST", url, headers: { cookie }, payload });
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res;
};
const suplantar = (cookie: string) =>
  post(cookie, "/api/suplantacion", {
    sujetoId: personas.get(LUCIA)?.id,
    motivo: "Comprobar quién la usa",
    minutos: 15,
  });

beforeAll(async () => {
  carpeta = mkdtempSync(join(tmpdir(), "uso-"));
  await crearClaves(carpeta);
  claves = await cargarClaves(carpeta);
});
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));
beforeEach(async () => {
  enMinuto(0);
  await limpiarSuplantaciones();
  app = await crearAppConTokens([LUCIA, IVAN], {
    ahora: () => ahora,
    clavesPase: claves,
    entorno: {
      aplicacionesWeb: new Map([["expedientes", "/expedientes/"]]),
      entornoPruebas: false,
    },
  });
  // Administra Expedientes, pero no es administradora global.
  await fijarPermisos(LUCIA, EXPEDIENTES, { esusuarioadministrador: "Sí" });
  personas = new Map(
    (
      await conBd((db) => db.selectFrom("usuarios").select(["id", "email", "nombre"]).execute())
    ).map((u) => [u.email, u]),
  );
  admin = await cookieDe(IVAN);
});
afterEach(() => app.close());

it("cuenta quien ha entrado en esa aplicación con la sesión abierta; la entrada más reciente, primero", async () => {
  const [lucia, marta] = [await cookieDe(LUCIA), await cookieDe(MARTA)];
  await abrir(marta, 204, "GET", "riesgos");
  await esperar();
  const primera = enMinuto(1);
  await abrir(lucia);
  const segunda = enMinuto(2);
  await abrir(marta);
  const antes = await todoElEsquema();
  await esperar(fila(MARTA, segunda), fila(LUCIA, primera));
  // Solo lee: ni sesiones, ni entradas, ni auditoría.
  expect(await todoElEsquema()).toBe(antes);
});

it("sin actividad, deja de contar a los 60 minutos, cuando el servidor deja de aceptar la sesión", async () => {
  const lucia = await cookieDe(LUCIA);
  const entrada = enMinuto(0);
  await abrir(lucia);
  enMinuto(30);
  admin = await cookieDe(IVAN);
  enMinuto(59, 59);
  await esperar(fila(LUCIA, entrada));
  enMinuto(60);
  await esperar();
  expect((await app.inject({ url: "/api/me", headers: { cookie: lucia } })).statusCode).toBe(401);
});

it("con actividad, deja de contar a las 8 horas", async () => {
  const lucia = await cookieDe(LUCIA);
  const entrada = enMinuto(0);
  for (let m = 0; m < 480; m += 30) {
    enMinuto(m);
    await abrir(lucia);
  }
  admin = await cookieDe(IVAN);
  enMinuto(479, 59);
  await esperar(fila(LUCIA, entrada));
  enMinuto(480);
  await esperar();
});

it("con varias sesiones sale una vez, con la última entrada de las que siguen abiertas", async () => {
  const [una, otra] = [await cookieDe(LUCIA), await cookieDe(LUCIA)];
  const primera = enMinuto(1);
  await abrir(una);
  const segunda = enMinuto(5);
  await abrir(otra);
  await esperar(fila(LUCIA, segunda));
  await post(otra, "/api/auth/logout");
  await esperar(fila(LUCIA, primera));
  await post(una, "/api/auth/logout");
  await esperar();
});

it("no cuenta a quien está desactivado: el servidor ya no acepta su sesión", async () => {
  await abrir(await cookieDe(LUCIA));
  await ponerPersona(LUCIA, { activado: 0 });
  try {
    await esperar();
  } finally {
    await ponerPersona(LUCIA, { activado: -1 });
  }
});

it("no cuentan las entradas denegadas: sin permiso o al escribir en «Ver como»", async () => {
  const [lucia, marta] = [await cookieDe(LUCIA), await cookieDe(MARTA)];
  await suplantar(marta);
  await abrir(marta, 403, "POST");
  await quitarPermisos(LUCIA);
  await abrir(lucia, 403);
  await esperar();
});

it("no cuenta el uso con un token, aunque la persona tenga la sesión abierta", async () => {
  const payload = {
    nombre: "Asistente",
    dias: 90,
    ambitos: ["expedientes.expedientes:leer"],
    contrasena: CONTRASENA(LUCIA),
  };
  const { valor } = (await post(await cookieDe(LUCIA), "/api/tokens", payload)).json();
  const headers = { authorization: `Bearer ${valor}`, "x-puerta-aplicacion": "expedientes" };
  expect((await app.inject({ url: "/api/interno/pase", headers })).statusCode).toBe(204);
  await esperar();
});

it("en una suplantación sale quien está delante, y a quién ve o por quién actúa solo mientras dura", async () => {
  const marta = await cookieDe(MARTA);
  const propia = enMinuto(1);
  await abrir(marta);
  await suplantar(marta);
  await esperar(fila(MARTA, propia));
  const vista = enMinuto(2);
  await abrir(marta);
  const nombre = personas.get(LUCIA)?.nombre;
  await esperar(fila(MARTA, vista, { modo: "ver", nombre }));
  await post(marta, "/api/suplantacion/actuar", { motivo: "Comprobar quién la usa" });
  await esperar(fila(MARTA, vista, { modo: "actuar", nombre }));
  // A los 15 minutos vence, aunque nadie haya salido de ella.
  enMinuto(16);
  await esperar(fila(MARTA, propia));
});

it("quien solo ha entrado viendo a otra persona deja de salir al dejar de verla", async () => {
  const marta = await cookieDe(MARTA);
  await suplantar(marta);
  const vista = enMinuto(1);
  await abrir(marta);
  await esperar(fila(MARTA, vista, { modo: "ver", nombre: personas.get(LUCIA)?.nombre }));
  enMinuto(16);
  await esperar();
});

it("de una aplicación que sigue en Access no dice que no la use nadie", async () => {
  const res = await pedir(admin, RIESGOS);
  expect([res.statusCode, res.json()]).toEqual([200, { estado: "access" }]);
});

it("sin fila en `tbaplicaciones` da 404, y con un identificador mal formado, 400", async () => {
  await conBd((db) =>
    sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${EXPEDIENTES}`.execute(
      db,
    ),
  );
  const [sinFila, mala] = [await pedir(admin), await pedir(admin, "abc")];
  expect([sinFila.statusCode, sinFila.json()]).toEqual([
    404,
    { error: "La aplicación no existe." },
  ]);
  expect([mala.statusCode, mala.json()]).toEqual([400, { error: "Identificador no válido." }]);
});

it("solo es para la administración global y con su propia identidad", async () => {
  expect((await pedir(undefined)).statusCode).toBe(401);
  const deAplicacion = await pedir(await cookieDe(LUCIA));
  expect(deAplicacion.statusCode).toBe(403);
  expect(deAplicacion.json()).toEqual({
    error: "Solo las personas administradoras pueden hacer esto.",
  });
  const marta = await cookieDe(MARTA);
  await suplantar(marta);
  const suplantando = async () => {
    const res = await pedir(marta);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      error: "No se pueden consultar las aplicaciones mientras se ve o se actúa como otra persona.",
    });
  };
  await suplantando();
  await post(marta, "/api/suplantacion/actuar", { motivo: "Comprobar quién la usa" });
  await suplantando();
});

it("con un token personal se rechaza, también el de una administradora global", async () => {
  const payload = {
    nombre: "Asistente",
    dias: 90,
    ambitos: ["personas.datos:leer"],
    contrasena: CONTRASENA(IVAN),
  };
  const { valor } = (await post(admin, "/api/tokens", payload)).json();
  const res = await app.inject({
    url: `/api/admin/aplicaciones/${EXPEDIENTES}/uso`,
    headers: { authorization: `Bearer ${valor}` },
  });
  expect([res.statusCode, res.json().codigo]).toEqual([403, "token_no_admitido"]);
});
