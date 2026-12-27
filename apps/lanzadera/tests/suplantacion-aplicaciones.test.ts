import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type ClavesPase, cargarClaves, crearClaves } from "../src/server/pase-claves.js";
import {
  abrirAplicacion,
  conBd,
  crearApp,
  darAcceso,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  quitarPermisos,
  sesionDe,
} from "./helpers.js";

const MOTIVO = "Comprobar qué aplicaciones abrió";

/** Una ruta de la API de la Lanzadera que responde 200, con el nombre de una aplicación. */
const rutasDePrueba: FastifyPluginAsync = async (instancia) => {
  instancia.get("/api/condor", async () => ({ ok: true }));
};

let carpeta: string;
let claves: ClavesPase;
let app: FastifyInstance;
let ahora: Date;
let cookie: string;

beforeAll(async () => {
  carpeta = mkdtempSync(join(tmpdir(), "aplicaciones-abiertas-"));
  await crearClaves(carpeta);
  claves = await cargarClaves(carpeta);
});
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));
beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  await limpiarSuplantaciones();
  app = await crearApp(() => ahora, undefined, [rutasDePrueba], claves);
  await quitarPermisos(LUCIA);
  await darAcceso(LUCIA, "expedientes");
  await darAcceso(LUCIA, "condor");
  cookie = (await sesionDe(app, MARTA)).cookie;
});
afterEach(() => app.close());

const avanzar = (minutos: number) => {
  ahora = new Date(ahora.getTime() + minutos * 60_000);
};
const abrir = (aplicacion: string, metodo = "GET") =>
  abrirAplicacion(app, cookie, aplicacion, metodo);

async function iniciar(minutos = 60) {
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
  const res = await app.inject({
    method: "POST",
    url: "/api/suplantacion",
    headers: { cookie },
    payload: { sujetoId, motivo: MOTIVO, minutos },
  });
  expect(res.statusCode).toBe(201);
}
const salir = async () => {
  const res = await app.inject({
    method: "POST",
    url: "/api/suplantacion/salir",
    headers: { cookie },
  });
  expect(res.statusCode).toBe(200);
  return res.json();
};
const historial = async () => {
  const res = await app.inject({ method: "GET", url: "/api/suplantaciones", headers: { cookie } });
  expect(res.statusCode).toBe(200);
  return res.json() as {
    suplantaciones: { aplicacionesAbiertas: { clave: string; nombre: string }[] }[];
    aplicacionesDesde: string | null;
  };
};
/** Las abiertas de la suplantación en curso, vistas en el historial y luego en el resumen al salir. */
async function abiertasAlSalir() {
  const enHistorial = (await historial()).suplantaciones[0]?.aplicacionesAbiertas;
  const enResumen = (await salir()).aplicacionesAbiertas;
  const enHistorialFinal = (await historial()).suplantaciones[0]?.aplicacionesAbiertas;
  expect(enHistorial).toEqual(enResumen);
  expect(enHistorialFinal).toEqual(enResumen);
  return enResumen as { clave: string; nombre: string }[];
}
const nombreDe = async (clave: string) =>
  conBd(
    async (db) =>
      (
        await db
          .selectFrom("aplicaciones")
          .select("nombre")
          .where("clave", "=", clave)
          .executeTakeFirstOrThrow()
      ).nombre,
  );

describe("aplicaciones abiertas durante una suplantación", () => {
  it("cuentan las entradas y no los rechazos (solo lectura, sin acceso)", async () => {
    await iniciar();
    expect((await abrir("condor")).statusCode).toBe(204);
    expect((await abrir("expedientes", "POST")).statusCode).toBe(403); // solo lectura
    expect((await abrir("hps")).statusCode).toBe(403); // sin acceso
    expect(await abiertasAlSalir()).toEqual([
      { clave: "condor", nombre: await nombreDe("condor") },
    ]);
  });

  it("solo se leen de las entradas: una petición a la API de la Lanzadera no cuenta", async () => {
    await iniciar();
    const res = await app.inject({ method: "GET", url: "/api/condor", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(await abiertasAlSalir()).toEqual([]);
  });

  it("salen una vez cada una y en el orden del catálogo, con clave y nombre", async () => {
    await iniciar();
    for (const clave of ["condor", "expedientes", "condor"]) await abrir(clave);
    const catalogo = await conBd((db) =>
      db.selectFrom("aplicaciones").select(["clave", "nombre"]).orderBy("id").execute(),
    );
    expect(await abiertasAlSalir()).toEqual(
      catalogo.filter((a) => ["condor", "expedientes"].includes(a.clave)),
    );
  });

  it("lo abierto fuera de la suplantación, o en otra, no aparece", async () => {
    await abrir("condor"); // antes, con su propia identidad
    await iniciar();
    await abrir("expedientes");
    const primera = await abiertasAlSalir();
    expect(primera.map((a) => a.clave)).toEqual(["expedientes"]);
    await abrir("condor"); // después de salir, con su propia identidad
    await iniciar();
    expect(await abiertasAlSalir()).toEqual([]);
    const { suplantaciones } = await historial();
    expect(suplantaciones.map((s) => s.aplicacionesAbiertas.map((a) => a.clave))).toEqual([
      [],
      ["expedientes"],
    ]);
  });

  it("los servicios comunes no aparecen, aunque la entrada conste", async () => {
    await iniciar();
    expect((await abrir("servicios-comunes")).statusCode).toBe(204);
    expect((await abrir("expedientes")).statusCode).toBe(204);
    const filas = await conBd((db) =>
      db
        .selectFrom("entradas_aplicacion")
        .select(["aplicacion", "resultado"])
        .where("suplantacion_id", "is not", null)
        .execute(),
    );
    expect(filas).toContainEqual({ aplicacion: "servicios-comunes", resultado: "entrada" });
    expect((await abiertasAlSalir()).map((a) => a.clave)).toEqual(["expedientes"]);
  });
});

describe("desde cuándo constan las aplicaciones abiertas", () => {
  it("sin ninguna entrada registrada, null", async () => {
    await iniciar();
    expect((await historial()).aplicacionesDesde).toBeNull();
  });

  it("es el momento de la primera fila de cualquier aplicación y resultado", async () => {
    await iniciar();
    expect((await abrir("hps")).statusCode).toBe(403); // un rechazo también cuenta
    const primera = ahora.toISOString();
    avanzar(5);
    expect((await abrir("condor")).statusCode).toBe(204);
    expect((await historial()).aplicacionesDesde).toBe(primera);
  });
});

describe("quién puede pedir el historial y el resumen al salir", () => {
  it("salir sin sesión responde 401 y con una persona no administradora 403, sin terminar la suplantación", async () => {
    await iniciar();
    const sinSesion = await app.inject({ method: "POST", url: "/api/suplantacion/salir" });
    expect(sinSesion.statusCode).toBe(401);
    const lucia = (await sesionDe(app, LUCIA)).cookie;
    const vista = await app.inject({
      method: "POST",
      url: "/api/suplantacion/salir",
      headers: { cookie: lucia },
    });
    expect(vista.statusCode).toBe(403);
    expect(vista.json()).toEqual({ error: "Solo las personas administradoras pueden hacer esto." });
    expect((await historial()).suplantaciones[0]).toMatchObject({ enCurso: true });
  });
});
