import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import type { Kysely } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import { type ClavesPase, cargarClaves, crearClaves } from "../src/server/pase-claves.js";
import { ipDe } from "../src/server/suplantacion.js";
import { NINGUN_PERMISO } from "../src/shared/permisos.js";
import {
  abrirAplicacion,
  auditoriaCompleta,
  crearApp,
  darAcceso,
  ELENA,
  IVAN,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  sesionDe,
} from "./helpers.js";

const MOTIVO = "Incidencia: no ve la tesela de Condor";
const MOTIVO_ACTUAR = "Reproducir el error con su perfil exacto";
const CARGO_PRUEBA = "Cargo cambiado por la prueba";
const SOLO_LECTURA = { error: "Solo lectura: estás viendo como otra persona" };
const SOLO_ADMIN = { error: "Solo las personas administradoras pueden hacer esto." };

let app: FastifyInstance;
let db: Kysely<Database>;
let ahora: Date;
let carpetaClaves: string;
let claves: ClavesPase;

/** Rutas que solo existen en las pruebas: una escritura sobre la persona vista y una "aplicación". */
const rutasDePrueba: FastifyPluginAsync = async (instancia) => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
    instancia.route({
      method,
      url: "/api/pruebas/cargo",
      handler: async (request) => {
        await db
          .updateTable("usuarios")
          .set({ cargo: CARGO_PRUEBA })
          .where("id", "=", request.identidad?.efectivoId ?? 0)
          .execute();
        return { ok: true };
      },
    });
  }
  instancia.get("/api/condor", async () => ({ app: "condor" }));
};

beforeAll(async () => {
  carpetaClaves = mkdtempSync(join(tmpdir(), "suplantacion-"));
  await crearClaves(carpetaClaves);
  claves = await cargarClaves(carpetaClaves);
});
afterAll(() => rmSync(carpetaClaves, { recursive: true, force: true }));
beforeEach(async () => {
  await limpiarSuplantaciones();
  ahora = new Date("2026-12-14T10:00:00Z");
  db = createDb(loadDatabaseUrl());
  app = await crearApp(() => ahora, undefined, [rutasDePrueba], claves);
});
afterEach(async () => {
  await app.close();
  await db.destroy();
});

const idDe = async (email: string) =>
  (
    await db
      .selectFrom("usuarios")
      .select("id")
      .where("email", "=", email)
      .executeTakeFirstOrThrow()
  ).id;
const cargoDe = async (email: string) =>
  (
    await db
      .selectFrom("usuarios")
      .select("cargo")
      .where("email", "=", email)
      .executeTakeFirstOrThrow()
  ).cargo;
const filas = async () => ({
  suplantaciones: await db.selectFrom("suplantaciones").selectAll().orderBy("id").execute(),
  auditoria: await auditoriaCompleta(db),
  avisos: await db.selectFrom("avisos_usuario").selectAll().orderBy("id").execute(),
});
const avanzar = (minutos: number) => {
  ahora = new Date(ahora.getTime() + minutos * 60_000);
};

type Cabeceras = { cookie: string } & Record<string, string>;

function iniciar(headers: Cabeceras, cuerpo: object) {
  return app.inject({ method: "POST", url: "/api/suplantacion", headers, payload: cuerpo });
}
const actuar = (headers: Cabeceras, motivo: string = MOTIVO_ACTUAR) =>
  app.inject({ method: "POST", url: "/api/suplantacion/actuar", headers, payload: { motivo } });
const salir = (headers: Cabeceras) =>
  app.inject({ method: "POST", url: "/api/suplantacion/salir", headers });
const get = (headers: Cabeceras, url: string) => app.inject({ method: "GET", url, headers });
const escribir = (headers: Cabeceras, method: "POST" | "PUT" | "PATCH" | "DELETE" = "POST") =>
  app.inject({ method, url: "/api/pruebas/cargo", headers });

/** Marta empieza a ver como Lucía; devuelve su cabecera y los ids. */
async function martaVeComoLucia(minutos = 30) {
  const headers = await sesionDe(app, MARTA);
  const lucia = await idDe(LUCIA);
  const res = await iniciar(headers, { sujetoId: lucia, motivo: MOTIVO, minutos });
  expect(res.statusCode).toBe(201);
  return { headers, lucia, marta: await idDe(MARTA) };
}

describe("POST /api/suplantacion: quién puede y a quién", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      payload: { sujetoId: 1, motivo: MOTIVO, minutos: 30 },
    });
    expect(res.statusCode).toBe(401);
    expect((await filas()).suplantaciones).toHaveLength(0);
  });

  it("una persona no administradora recibe 403 y no queda ninguna fila", async () => {
    const headers = await sesionDe(app, LUCIA);
    const res = await iniciar(headers, {
      sujetoId: await idDe(JORGE),
      motivo: MOTIVO,
      minutos: 30,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(SOLO_ADMIN);
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
    const me = await get(headers, "/api/me");
    expect(me.json().usuario.nombre).toBe("Persona Prueba25");
  });

  it("no se puede ver como otra persona administradora", async () => {
    const res = await iniciar(await sesionDe(app, MARTA), {
      sujetoId: await idDe(IVAN),
      motivo: MOTIVO,
      minutos: 30,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "No se puede ver como una persona administradora." });
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
  });

  it("no se puede ver como uno mismo", async () => {
    const res = await iniciar(await sesionDe(app, MARTA), {
      sujetoId: await idDe(MARTA),
      motivo: MOTIVO,
      minutos: 30,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "No puedes ver como tu propio usuario." });
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
  });

  it("una persona que no existe responde 404", async () => {
    const res = await iniciar(await sesionDe(app, MARTA), {
      sujetoId: 999999,
      motivo: MOTIVO,
      minutos: 30,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "La persona no existe." });
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
  });
});

describe("POST /api/suplantacion: datos", () => {
  const ERROR = {
    error: "Indica un motivo de al menos 10 caracteres y una duración de 15, 30 o 60 minutos.",
  };

  it.each([
    ["sin motivo", { minutos: 30 }],
    ["con un motivo de menos de 10 caracteres", { motivo: "corto", minutos: 30 }],
    ["con un motivo que solo son espacios", { motivo: "              ", minutos: 30 }],
    ["con un motivo corto una vez recortado", { motivo: "   corto   ", minutos: 30 }],
    ["con una duración no permitida", { motivo: MOTIVO, minutos: 45 }],
    ["sin duración", { motivo: MOTIVO }],
  ])("%s responde 400 y no crea nada", async (_caso, extra) => {
    const headers = await sesionDe(app, MARTA);
    const res = await iniciar(headers, { sujetoId: await idDe(LUCIA), ...extra });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual(ERROR);
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
  });

  it("empieza en modo ver con el motivo recortado y la duración elegida", async () => {
    const headers = await sesionDe(app, MARTA);
    const lucia = await idDe(LUCIA);
    const marta = await idDe(MARTA);
    const res = await iniciar(headers, { sujetoId: lucia, motivo: `  ${MOTIVO}  `, minutos: 15 });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      suplantacion: {
        actor: { id: marta, nombre: "Persona Prueba01" },
        sujeto: { id: lucia, nombre: "Persona Prueba25" },
        motivo: MOTIVO,
        finPrevisto: "2026-12-14T10:15:00.000Z",
        modo: "ver",
      },
    });
    const { suplantaciones, auditoria } = await filas();
    expect(suplantaciones).toHaveLength(1);
    expect(suplantaciones[0]).toMatchObject({
      actor_id: marta,
      sujeto_id: lucia,
      motivo: MOTIVO,
      inicio: ahora,
      fin_previsto: new Date("2026-12-14T10:15:00Z"),
      fin_real: null,
      modo_actuar_desde: null,
      motivo_actuar: null,
      finalizada_por: null,
    });
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({
      actor_id: marta,
      sujeto_id: lucia,
      suplantacion_id: suplantaciones[0]?.id,
      metodo: "POST",
      ruta: "/api/suplantacion",
      resultado: 201,
      detalle: { evento: "inicio", modo: "ver", motivo: MOTIVO, minutos: 15 },
    });
  });

  it("no permite empezar otra mientras hay una en curso", async () => {
    const { headers, lucia } = await martaVeComoLucia();
    const antes = await filas();
    const res = await iniciar(headers, { sujetoId: lucia, motivo: MOTIVO, minutos: 30 });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "Ya hay una suplantación en curso." });
    expect((await filas()).suplantaciones).toEqual(antes.suplantaciones);
  });
});

describe("modo «Ver como»: solo lectura", () => {
  it("/api/me responde como la persona vista, con los datos de la suplantación", async () => {
    const { headers, lucia, marta } = await martaVeComoLucia();
    const res = await get(headers, "/api/me");
    expect(res.statusCode).toBe(200);
    const me = res.json();
    expect(me.usuario).toEqual({
      id: lucia,
      email: LUCIA,
      nombre: "Persona Prueba25",
      cargo: "Tramitadora · Contratación",
    });
    expect(me.esAdmin).toBe(false);
    expect(me.aplicaciones).toHaveLength(8);
    expect(me.aplicaciones[0]).toMatchObject({
      clave: "expedientes",
      permisos: { ...NINGUN_PERMISO, EsUsuarioTecnico: true },
    });
    expect(me.otrasAplicaciones.map((a: { clave: string }) => a.clave)).toEqual([
      "contratos",
      "agedys-tec",
      "seguridad",
      "brass",
    ]);
    expect(me.suplantacion).toEqual({
      actor: { id: marta, nombre: "Persona Prueba01" },
      sujeto: { id: lucia, nombre: "Persona Prueba25" },
      motivo: MOTIVO,
      finPrevisto: "2026-12-14T10:30:00.000Z",
      modo: "ver",
    });
  });

  it("/api/me sin suplantación lleva suplantacion: null", async () => {
    const res = await get(await sesionDe(app, MARTA), "/api/me");
    expect(res.json().suplantacion).toBeNull();
    expect(res.json().esAdmin).toBe(true);
  });

  it("/api/resumen responde con las aplicaciones de la persona vista", async () => {
    const { headers } = await martaVeComoLucia();
    const res = await get(headers, "/api/resumen");
    expect(res.statusCode).toBe(200);
    const claves = res.json().aplicaciones.map((a: { clave: string }) => a.clave);
    expect(claves).toEqual([
      "expedientes",
      "hps",
      "nc",
      "solicitudes-hps",
      "condor",
      "agedys-eco",
      "registros",
      "riesgos",
    ]);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)(
    "%s se rechaza con 403 y la base de datos no cambia",
    async (metodo) => {
      const { headers } = await martaVeComoLucia();
      const cargoAntes = await cargoDe(LUCIA);
      const antes = await filas();
      const res = await escribir(headers, metodo);
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual(SOLO_LECTURA);
      expect(await cargoDe(LUCIA)).toBe(cargoAntes);
      const despues = await filas();
      expect(despues.suplantaciones).toEqual(antes.suplantaciones);
      expect(despues.avisos).toEqual([]);
    },
  );

  it("la escritura rechazada queda auditada con ambos ids y su 403", async () => {
    const { headers, lucia, marta } = await martaVeComoLucia();
    await escribir(headers);
    const { auditoria } = await filas();
    expect(auditoria.at(-1)).toMatchObject({
      actor_id: marta,
      sujeto_id: lucia,
      metodo: "POST",
      ruta: "/api/pruebas/cargo",
      resultado: 403,
    });
  });

  it("también rechaza la escritura mandando la cabecera de confirmación", async () => {
    const { headers } = await martaVeComoLucia();
    const res = await escribir({ ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(SOLO_LECTURA);
    expect(await cargoDe(LUCIA)).not.toBe(CARGO_PRUEBA);
  });

  it("el historial funciona durante la suplantación, evaluado como la persona administradora", async () => {
    const { headers, lucia, marta } = await martaVeComoLucia();
    const res = await get(headers, "/api/suplantaciones");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      suplantaciones: [
        {
          id: expect.any(Number),
          actor: { id: marta, nombre: "Persona Prueba01" },
          sujeto: { id: lucia, nombre: "Persona Prueba25" },
          motivo: MOTIVO,
          inicio: "2026-12-14T10:00:00.000Z",
          finPrevisto: "2026-12-14T10:30:00.000Z",
          fin: null,
          duracionSegundos: 0,
          modo: "ver",
          motivoActuar: null,
          finalizadaPor: null,
          enCurso: true,
          aplicacionesAbiertas: [],
          escriturasSinResultado: 0,
        },
      ],
      aplicacionesDesde: null,
    });
  });

  it("salir está permitido y devuelve el resumen", async () => {
    const { headers, lucia } = await martaVeComoLucia();
    const res = await salir(headers);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ sujeto: { id: lucia }, modo: "ver" });
  });

  it("una persona sin suplantación no puede usar «actuar» ni «salir»", async () => {
    const headers = await sesionDe(app, MARTA);
    const a = await actuar(headers);
    expect(a.statusCode).toBe(409);
    expect(a.json()).toEqual({ error: "No hay ninguna suplantación en curso." });
    const s = await salir(headers);
    expect(s.statusCode).toBe(409);
    expect(s.json()).toEqual({ error: "No hay ninguna suplantación en curso." });
  });

  it("sin suplantación la persona administradora escribe con normalidad, sin auditoría de suplantación", async () => {
    const headers = await sesionDe(app, MARTA);
    const res = await escribir(headers);
    expect(res.statusCode).toBe(200);
    await get(headers, "/api/me");
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
  });
});

describe("modo «Actuar como»", () => {
  it.each([
    ["sin motivo", undefined],
    ["con un motivo de menos de 10 caracteres", "corto"],
    ["con un motivo de espacios", "            "],
  ])("escalar %s responde 400 y sigue en modo ver", async (_caso, motivo) => {
    const { headers } = await martaVeComoLucia();
    const res = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: motivo === undefined ? {} : { motivo },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Indica un motivo de al menos 10 caracteres." });
    const { suplantaciones } = await filas();
    expect(suplantaciones[0]).toMatchObject({ modo_actuar_desde: null, motivo_actuar: null });
    expect((await get(headers, "/api/me")).json().suplantacion.modo).toBe("ver");
  });

  it("escalar con motivo pasa a modo actuar y lo deja registrado", async () => {
    const { headers, lucia, marta } = await martaVeComoLucia();
    avanzar(5);
    const res = await actuar(headers, `  ${MOTIVO_ACTUAR}  `);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      suplantacion: {
        actor: { id: marta, nombre: "Persona Prueba01" },
        sujeto: { id: lucia, nombre: "Persona Prueba25" },
        motivo: MOTIVO,
        finPrevisto: "2026-12-14T10:30:00.000Z",
        modo: "actuar",
      },
    });
    const { suplantaciones, auditoria } = await filas();
    expect(suplantaciones[0]).toMatchObject({
      modo_actuar_desde: ahora,
      motivo_actuar: MOTIVO_ACTUAR,
    });
    expect(auditoria.at(-1)).toMatchObject({
      actor_id: marta,
      sujeto_id: lucia,
      ruta: "/api/suplantacion/actuar",
      resultado: 200,
      detalle: { evento: "actuar", modo: "ver", motivo: MOTIVO_ACTUAR },
    });
    expect((await get(headers, "/api/me")).json().suplantacion.modo).toBe("actuar");
  });

  it("no se puede escalar dos veces", async () => {
    const { headers } = await martaVeComoLucia();
    await actuar(headers);
    const res = await actuar(headers, "Otro motivo distinto del primero");
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "Ya estás actuando como esta persona." });
    expect((await filas()).suplantaciones[0]?.motivo_actuar).toBe(MOTIVO_ACTUAR);
  });

  it("una escritura sin X-Confirmar-Actuar responde 428 y no cambia nada", async () => {
    const { headers } = await martaVeComoLucia();
    await actuar(headers);
    const antes = await filas();
    const res = await escribir(headers);
    expect(res.statusCode).toBe(428);
    expect(res.json()).toEqual({
      error: "Confirma la acción: falta la cabecera X-Confirmar-Actuar.",
    });
    expect(await cargoDe(LUCIA)).not.toBe(CARGO_PRUEBA);
    const despues = await filas();
    expect(despues.avisos).toEqual([]);
    expect(despues.suplantaciones).toEqual(antes.suplantaciones);
    expect(despues.auditoria.at(-1)).toMatchObject({ metodo: "POST", resultado: 428 });
  });

  it("una confirmación distinta de 1 tampoco vale", async () => {
    const { headers } = await martaVeComoLucia();
    await actuar(headers);
    const res = await escribir({ ...headers, "x-confirmar-actuar": "0" });
    expect(res.statusCode).toBe(428);
    expect(await cargoDe(LUCIA)).not.toBe(CARGO_PRUEBA);
  });

  it("con la confirmación la escritura se hace, se audita con ambos ids y avisa a la persona", async () => {
    const { headers, lucia, marta } = await martaVeComoLucia();
    await actuar(headers);
    const res = await escribir({ ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(await cargoDe(LUCIA)).toBe(CARGO_PRUEBA);

    const { suplantaciones, auditoria, avisos } = await filas();
    expect(auditoria.at(-1)).toMatchObject({
      actor_id: marta,
      sujeto_id: lucia,
      suplantacion_id: suplantaciones[0]?.id,
      metodo: "POST",
      ruta: "/api/pruebas/cargo",
      ip: "127.0.0.1",
      resultado: 200,
      detalle: { modo: "actuar", escritura: true },
    });
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({
      usuario_id: lucia,
      momento: ahora,
      leido: false,
      texto: `Persona Prueba01 realizó POST /api/pruebas/cargo actuando como tú. Motivo: ${MOTIVO_ACTUAR}`,
    });
  });

  it("las lecturas no necesitan confirmación ni generan avisos", async () => {
    const { headers } = await martaVeComoLucia();
    await actuar(headers);
    expect((await get(headers, "/api/me")).statusCode).toBe(200);
    expect((await get(headers, "/api/suplantaciones")).statusCode).toBe(200);
    expect((await filas()).avisos).toEqual([]);
  });

  it("salir no pide confirmación en modo actuar", async () => {
    const { headers } = await martaVeComoLucia();
    await actuar(headers);
    expect((await salir(headers)).statusCode).toBe(200);
  });
});

describe("caducidad", () => {
  it("pasado fin_previsto /api/me vuelve a ser la persona administradora y la fila queda «caducada»", async () => {
    const { headers, lucia, marta } = await martaVeComoLucia(15);
    avanzar(14);
    expect((await get(headers, "/api/me")).json().usuario.id).toBe(lucia);

    avanzar(1);
    const res = await get(headers, "/api/me");
    expect(res.statusCode).toBe(200);
    expect(res.json().usuario.id).toBe(marta);
    expect(res.json().esAdmin).toBe(true);
    expect(res.json().suplantacion).toBeNull();

    const { suplantaciones, auditoria } = await filas();
    expect(suplantaciones[0]).toMatchObject({
      fin_real: new Date("2026-12-14T10:15:00Z"),
      finalizada_por: "caducada",
    });
    const caducada = auditoria.filter((a) => a.detalle.evento === "caducada");
    expect(caducada).toHaveLength(1);
    expect(caducada[0]).toMatchObject({
      actor_id: marta,
      sujeto_id: lucia,
      suplantacion_id: suplantaciones[0]?.id,
    });
  });

  it("tras caducar las escrituras ya no se rechazan por solo lectura", async () => {
    const { headers } = await martaVeComoLucia(15);
    avanzar(16);
    const res = await escribir(headers);
    expect(res.statusCode).toBe(200);
    expect(await cargoDe(MARTA)).toBe(CARGO_PRUEBA);
    expect(await cargoDe(LUCIA)).not.toBe(CARGO_PRUEBA);
  });

  it("el historial cierra como caducadas las que vencieron sin que nadie las usara", async () => {
    const { lucia, marta } = await martaVeComoLucia(15);
    avanzar(20);
    const otra = await sesionDe(app, MARTA);
    const res = await get(otra, "/api/suplantaciones");
    expect(res.json().suplantaciones).toEqual([
      expect.objectContaining({
        actor: { id: marta, nombre: "Persona Prueba01" },
        sujeto: { id: lucia, nombre: "Persona Prueba25" },
        fin: "2026-12-14T10:15:00.000Z",
        duracionSegundos: 900,
        finalizadaPor: "caducada",
        enCurso: false,
      }),
    ]);
  });

  it("no se puede escalar una suplantación caducada", async () => {
    const { headers } = await martaVeComoLucia(15);
    avanzar(16);
    const res = await actuar(headers);
    expect(res.statusCode).toBe(409);
    expect((await filas()).suplantaciones[0]?.modo_actuar_desde).toBeNull();
  });
});

describe("salir y cerrar sesión", () => {
  it("salir devuelve duración, aplicaciones abiertas y escrituras, y restablece la sesión", async () => {
    const { headers, lucia, marta } = await martaVeComoLucia();
    // Las aplicaciones se abren por la puerta, que pide el pase a la Lanzadera: ahí queda la entrada.
    await darAcceso(LUCIA, "condor");
    await abrirAplicacion(app, headers.cookie, "condor");
    await abrirAplicacion(app, headers.cookie, "condor");
    await get(headers, "/api/me");
    avanzar(2);
    await actuar(headers);
    await escribir({ ...headers, "x-confirmar-actuar": "1" });
    await escribir(headers); // 428: no cuenta como escritura hecha
    avanzar(3);

    const res = await salir(headers);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      actor: { id: marta, nombre: "Persona Prueba01" },
      sujeto: { id: lucia, nombre: "Persona Prueba25" },
      motivo: MOTIVO,
      modo: "actuar",
      inicio: "2026-12-14T10:00:00.000Z",
      fin: "2026-12-14T10:05:00.000Z",
      duracionSegundos: 300,
      aplicacionesAbiertas: [{ clave: "condor", nombre: "Condor" }],
      escrituras: 1,
    });

    const { suplantaciones, auditoria } = await filas();
    expect(suplantaciones[0]).toMatchObject({
      fin_real: ahora,
      finalizada_por: "actor",
    });
    expect(auditoria.at(-1)).toMatchObject({
      actor_id: marta,
      sujeto_id: lucia,
      ruta: "/api/suplantacion/salir",
      resultado: 200,
      detalle: { evento: "salir" },
    });
    const me = (await get(headers, "/api/me")).json();
    expect(me.usuario.id).toBe(marta);
    expect(me.suplantacion).toBeNull();
    const sesion = await db
      .selectFrom("sesiones")
      .select(["sujeto_id", "suplantacion_id"])
      .execute();
    expect(sesion).toEqual([{ sujeto_id: null, suplantacion_id: null }]);
  });

  it("cerrar sesión durante la suplantación la termina (finalizada por la persona) y cierra la sesión", async () => {
    const { headers, lucia, marta } = await martaVeComoLucia();
    avanzar(4);
    const out = await app.inject({ method: "POST", url: "/api/auth/logout", headers });
    expect(out.statusCode).toBe(204);

    const { suplantaciones, auditoria } = await filas();
    expect(suplantaciones[0]).toMatchObject({ fin_real: ahora, finalizada_por: "actor" });
    expect(auditoria.at(-1)).toMatchObject({
      actor_id: marta,
      sujeto_id: lucia,
      ruta: "/api/auth/logout",
      resultado: 204,
      detalle: { evento: "logout" },
    });
    expect((await get(headers, "/api/me")).statusCode).toBe(401);
    expect(await db.selectFrom("sesiones").selectAll().execute()).toEqual([]);
  });

  it("al volver a entrar la persona administradora ya no está suplantando", async () => {
    const { headers } = await martaVeComoLucia();
    await app.inject({ method: "POST", url: "/api/auth/logout", headers });
    const nueva = await sesionDe(app, MARTA);
    const me = (await get(nueva, "/api/me")).json();
    expect(me.suplantacion).toBeNull();
    expect(me.esAdmin).toBe(true);
  });
});

describe("auditoría de cada petición", () => {
  it("registra todas, también las lecturas, con ambos ids, método, ruta, ip y resultado", async () => {
    const { headers, lucia, marta } = await martaVeComoLucia();
    await get(headers, "/api/me");
    await get(headers, "/api/resumen?x=1");
    await get(headers, "/api/condor");
    await get(headers, "/api/no-existe");
    await escribir(headers);
    await get(headers, "/api/suplantaciones");

    const { suplantaciones, auditoria } = await filas();
    const id = suplantaciones[0]?.id;
    expect(
      auditoria.map((a) => [
        a.metodo,
        a.ruta,
        a.resultado,
        a.actor_id,
        a.sujeto_id,
        a.suplantacion_id,
        a.ip,
      ]),
    ).toEqual([
      ["POST", "/api/suplantacion", 201, marta, lucia, id, "127.0.0.1"],
      ["GET", "/api/me", 200, marta, lucia, id, "127.0.0.1"],
      ["GET", "/api/resumen", 200, marta, lucia, id, "127.0.0.1"],
      ["GET", "/api/condor", 200, marta, lucia, id, "127.0.0.1"],
      ["GET", "/api/no-existe", 404, marta, lucia, id, "127.0.0.1"],
      ["POST", "/api/pruebas/cargo", 403, marta, lucia, id, "127.0.0.1"],
      ["GET", "/api/suplantaciones", 200, marta, lucia, id, "127.0.0.1"],
    ]);
    for (const a of auditoria) expect(a.momento).toEqual(ahora);
  });

  it("la ip es la de la petición", async () => {
    const { headers } = await martaVeComoLucia();
    await app.inject({ method: "GET", url: "/api/me", headers, remoteAddress: "10.1.2.3" });
    expect((await filas()).auditoria.at(-1)?.ip).toBe("10.1.2.3");
  });

  it("si la conexión ya no tiene dirección, la auditoría anota «desconocida» en vez de fallar", async () => {
    expect(ipDe({ ip: undefined } as unknown as { ip: string })).toBe("desconocida");
    expect(ipDe({ ip: "   " })).toBe("desconocida");
    expect(ipDe({ ip: " 10.1.2.3 " })).toBe("10.1.2.3");
  });

  it("las peticiones anteriores o posteriores a la suplantación no se auditan", async () => {
    const headers = await sesionDe(app, MARTA);
    await get(headers, "/api/me");
    await iniciar(headers, { sujetoId: await idDe(LUCIA), motivo: MOTIVO, minutos: 30 });
    await salir(headers);
    const antes = (await filas()).auditoria.length;
    await get(headers, "/api/me");
    expect((await filas()).auditoria).toHaveLength(antes);
    expect(antes).toBe(2); // inicio + salir
  });
});

describe("GET /api/suplantaciones y GET /api/personas", () => {
  it("sin sesión responde 401", async () => {
    expect((await app.inject({ method: "GET", url: "/api/suplantaciones" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/personas" })).statusCode).toBe(401);
  });

  it("una persona no administradora recibe 403", async () => {
    const headers = await sesionDe(app, LUCIA);
    const h = await get(headers, "/api/suplantaciones");
    expect(h.statusCode).toBe(403);
    expect(h.json()).toEqual(SOLO_ADMIN);
    const p = await get(headers, "/api/personas");
    expect(p.statusCode).toBe(403);
    expect(p.json()).toEqual(SOLO_ADMIN);
  });

  it("la persona vista no puede usar el historial aunque la persona administradora sí", async () => {
    await martaVeComoLucia();
    const lucia = await sesionDe(app, LUCIA);
    expect((await get(lucia, "/api/suplantaciones")).statusCode).toBe(403);
  });

  it("lista las más recientes primero, con modo y aplicaciones abiertas", async () => {
    const { headers, lucia, marta } = await martaVeComoLucia();
    await darAcceso(LUCIA, "condor");
    await abrirAplicacion(app, headers.cookie, "condor");
    await actuar(headers);
    avanzar(10);
    await salir(headers);
    avanzar(5);
    const jorge = await idDe(JORGE);
    await iniciar(headers, {
      sujetoId: jorge,
      motivo: "Revisar sus listas de Expedientes",
      minutos: 60,
    });
    avanzar(1);

    const res = await get(headers, "/api/suplantaciones");
    const lista = res.json().suplantaciones;
    expect(lista.map((s: { sujeto: { id: number } }) => s.sujeto.id)).toEqual([jorge, lucia]);
    expect(lista[0]).toMatchObject({
      actor: { id: marta, nombre: "Persona Prueba01" },
      motivo: "Revisar sus listas de Expedientes",
      inicio: "2026-12-14T10:15:00.000Z",
      finPrevisto: "2026-12-14T11:15:00.000Z",
      fin: null,
      duracionSegundos: 60,
      modo: "ver",
      enCurso: true,
    });
    expect(lista[1]).toMatchObject({
      motivo: MOTIVO,
      modo: "actuar",
      motivoActuar: MOTIVO_ACTUAR,
      aplicacionesAbiertas: [{ clave: "condor", nombre: "Condor" }],
      fin: "2026-12-14T10:10:00.000Z",
      duracionSegundos: 600,
      finalizadaPor: "actor",
      enCurso: false,
    });
  });

  it("/api/personas lista a todas las personas con su condición de administradora", async () => {
    const res = await get(await sesionDe(app, MARTA), "/api/personas");
    expect(res.statusCode).toBe(200);
    const personas = res.json().personas as { email: string; esAdmin: boolean }[];
    expect(personas.map((p) => [p.email, p.esAdmin]).sort()).toEqual(
      [
        [LUCIA, false],
        [MARTA, true],
        [IVAN, true],
        [JORGE, false],
        [ELENA, false],
      ].sort(),
    );
    expect(Object.keys(personas[0] ?? {}).sort()).toEqual([
      "activa",
      "cargo",
      "email",
      "esAdmin",
      "id",
      "nombre",
    ]);
  });
});
