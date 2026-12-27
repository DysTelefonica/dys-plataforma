import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { sembrar } from "../src/server/seed-datos.js";
import { meSchema } from "../src/shared/auth.js";
import { marcoSchema } from "../src/shared/marco.js";
import {
  CREDENCIALES,
  conBd,
  ELENA,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  quitarPermisos,
  SESSION_SECRET,
  sesionDe,
} from "./helpers.js";

const WEB = "https://registros.ejemplo.invalid/";
const MOTIVO = "Motivo reservado: incidencia de acceso";
const DE_FONDO = { "x-peticion-de-fondo": "1" };
const INICIO = new Date("2026-12-14T10:00:00Z").getTime();

let app: FastifyInstance;
let ahora: Date;
const enMinuto = (m: number) => {
  ahora = new Date(INICIO + m * 60_000);
};

beforeEach(async () => {
  enMinuto(0);
  await limpiarSuplantaciones();
  const db = createDb(loadDatabaseUrl());
  await sembrar(db, CREDENCIALES);
  app = await buildApp({
    commit: "test",
    db,
    sessionSecret: SESSION_SECRET,
    ahora: () => ahora,
    entorno: { aplicacionesWeb: new Map([["registros", WEB]]), entornoPruebas: false },
  });
});
afterEach(() => app.close());

const marco = (headers: Record<string, string>) =>
  app.inject({ method: "GET", url: "/api/marco", headers });
const idDe = (email: string) =>
  conBd(
    async (db) =>
      (
        await db
          .selectFrom("usuarios")
          .select("id")
          .where("email", "=", email)
          .executeTakeFirstOrThrow()
      ).id,
  );
async function verComo(quien: string, sujeto: string, modo: "ver" | "actuar") {
  const headers = await sesionDe(app, quien);
  const inicio = await app.inject({
    method: "POST",
    url: "/api/suplantacion",
    headers,
    payload: { sujetoId: await idDe(sujeto), motivo: MOTIVO, minutos: 30 },
  });
  expect(inicio.statusCode).toBe(201);
  if (modo === "actuar") {
    const res = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: { motivo: "Reproducir el fallo con su perfil" },
    });
    expect(res.statusCode).toBeLessThan(300);
  }
  return headers;
}

/** Recorre la respuesta entera: todas las claves y todos los valores. */
function recorrer(dato: unknown, claves: string[] = [], valores: unknown[] = []) {
  if (Array.isArray(dato)) for (const d of dato) recorrer(d, claves, valores);
  else if (dato && typeof dato === "object")
    for (const [k, v] of Object.entries(dato)) {
      claves.push(k);
      recorrer(v, claves, valores);
    }
  else valores.push(dato);
  return { claves, valores };
}
async function sinDatosInternos(res: { body: string; json: () => unknown }) {
  const { claves, valores } = recorrer(res.json());
  for (const clave of claves)
    expect(clave).not.toMatch(/^id$|id$|mail|permis|motivo|actor|sujeto/i);
  // Ni identificadores ni cifras: solo textos y nulos.
  for (const v of valores) expect(["string", "object"]).toContain(typeof v);
  expect(res.body).not.toContain("@");
  expect(res.body).not.toContain("Motivo reservado");
  expect(res.body).not.toContain("Reproducir el fallo");
}

describe("GET /api/marco", () => {
  it("sin sesión, el mismo 401 que /api/me", async () => {
    const yo = await app.inject({ url: "/api/me" });
    const res = await marco({});
    expect(res.statusCode).toBe(401);
    expect(res.statusCode).toBe(yo.statusCode);
    expect(res.json()).toEqual(yo.json());
    // Nada de la persona ni de sus aplicaciones: solo el error.
    expect(Object.keys(res.json() as object)).toEqual(["error"]);
  });

  it("una persona corriente: sus aplicaciones, las web primero, y sin suplantación", async () => {
    const headers = await sesionDe(app, LUCIA);
    const res = await marco(headers);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const cuerpo = marcoSchema.parse(res.json());
    expect(cuerpo.suplantacion).toBeNull();
    expect(cuerpo.persona).toEqual({
      nombre: "Persona Prueba25",
      cargo: "Tramitadora · Contratación",
    });

    // Las mismas aplicaciones que /api/me, en su orden, con las web delante.
    const me = meSchema.parse((await app.inject({ url: "/api/me", headers })).json());
    const esperadas = me.aplicaciones.map((a) => ({
      clave: a.clave,
      nombre: a.nombre,
      url: a.url,
      estado: a.url ? "web" : "access",
    }));
    expect(cuerpo.aplicaciones).toEqual([
      ...esperadas.filter((a) => a.estado === "web"),
      ...esperadas.filter((a) => a.estado === "access"),
    ]);
    expect(cuerpo.aplicaciones[0]).toEqual({
      clave: "registros",
      nombre: expect.any(String),
      url: WEB,
      estado: "web",
    });
    expect(cuerpo.aplicaciones.length).toBeGreaterThan(1);
    expect(cuerpo.aplicaciones.slice(1).every((a) => a.url === null && a.estado === "access")).toBe(
      true,
    );
    expect(Object.keys(cuerpo).sort()).toEqual(["aplicaciones", "persona", "suplantacion"]);
  });

  it("una persona corriente no ve las aplicaciones a las que no tiene acceso", async () => {
    const headers = await sesionDe(app, LUCIA);
    const me = meSchema.parse((await app.inject({ url: "/api/me", headers })).json());
    const claves = marcoSchema
      .parse((await marco(headers)).json())
      .aplicaciones.map((a) => a.clave);
    expect(me.otrasAplicaciones.length).toBeGreaterThan(0);
    for (const otra of me.otrasAplicaciones) expect(claves).not.toContain(otra.clave);
    expect(claves.sort()).toEqual(me.aplicaciones.map((a) => a.clave).sort());
  });

  it("una persona sin ninguna aplicación recibe la lista vacía", async () => {
    await quitarPermisos(ELENA);
    const res = await marco(await sesionDe(app, ELENA));
    expect(res.statusCode).toBe(200);
    expect(marcoSchema.parse(res.json()).aplicaciones).toEqual([]);
  });

  it("una persona administradora ve todas las aplicaciones del menú", async () => {
    const headers = await sesionDe(app, MARTA);
    const res = await marco(headers);
    const me = meSchema.parse((await app.inject({ url: "/api/me", headers })).json());
    expect(
      marcoSchema
        .parse(res.json())
        .aplicaciones.map((a) => a.clave)
        .sort(),
    ).toEqual(me.aplicaciones.map((a) => a.clave).sort());
  });

  it.each([
    ["una persona corriente", LUCIA, undefined],
    ["una persona administradora", MARTA, undefined],
    ["«Ver como»", MARTA, "ver"],
    ["«Actuar como»", MARTA, "actuar"],
  ] as const)(
    "no lleva correos, identificadores, permisos ni motivo: %s",
    async (_caso, quien, modo) => {
      const headers = modo ? await verComo(quien, LUCIA, modo) : await sesionDe(app, quien);
      const res = await marco(headers);
      expect(res.statusCode).toBe(200);
      await sinDatosInternos(res);
    },
  );

  it.each(["ver", "actuar"] as const)(
    "«%s»: solo la persona vista y sus aplicaciones",
    async (modo) => {
      const headers = await verComo(MARTA, ELENA, modo);
      const res = await marco(headers);
      const cuerpo = marcoSchema.parse(res.json());
      expect(cuerpo.persona).toEqual({ nombre: "Persona Prueba27", cargo: "Técnica · Calidad" });
      expect(cuerpo.aplicaciones.map((a) => a.clave).sort()).toEqual([
        "expedientes",
        "nc",
        "registros",
        "riesgos",
      ]);
      // Nunca las de quien suplanta, que es administradora y las tiene todas.
      expect(cuerpo.aplicaciones.map((a) => a.clave)).not.toContain("seguridad");
      expect(cuerpo.suplantacion).toEqual({
        modo,
        nombre: "Persona Prueba27",
        finPrevisto: expect.stringMatching(/^2026-12-14T10:30:00\.\d{3}Z$/),
      });
    },
  );

  it.each(["ver", "actuar"] as const)(
    "«%s» caducada: vuelven las aplicaciones de quien administra, sin suplantación",
    async (modo) => {
      const headers = await verComo(MARTA, ELENA, modo);
      enMinuto(31);
      // Primera petición tras la caducidad: ninguna otra ruta la ha cerrado antes.
      const cuerpo = marcoSchema.parse((await marco(headers)).json());
      const me = meSchema.parse((await app.inject({ url: "/api/me", headers })).json());
      expect(cuerpo.suplantacion).toBeNull();
      expect(cuerpo.persona.nombre).toBe(me.usuario.nombre);
      expect(cuerpo.persona.nombre).not.toBe("Persona Prueba27");
      expect(cuerpo.aplicaciones.map((x) => x.clave)).toContain("seguridad");
      expect(cuerpo.aplicaciones.map((x) => x.clave).sort()).toEqual(
        me.aplicaciones.map((x) => x.clave).sort(),
      );
    },
  );

  it("no escribe nada: ni auditoría durante una suplantación ni avisos", async () => {
    const headers = await verComo(MARTA, LUCIA, "actuar");
    const contar = () =>
      conBd(async (db) => ({
        auditoria: (await db.selectFrom("auditoria").selectAll().execute()).length,
        avisos: (await db.selectFrom("avisos_usuario").selectAll().execute()).length,
      }));
    const antes = await contar();
    expect((await marco(headers)).statusCode).toBe(200);
    expect((await marco({ ...headers, ...DE_FONDO })).statusCode).toBe(200);
    expect(await contar()).toEqual(antes);
  });

  it("con la cabecera de petición de fondo no alarga la sesión", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    const marca = () =>
      conBd(
        async (db) =>
          (await db.selectFrom("sesiones").select("ultima_actividad").executeTakeFirstOrThrow())
            .ultima_actividad,
      );
    const inicial = await marca();
    enMinuto(20);
    expect((await marco({ cookie, ...DE_FONDO })).statusCode).toBe(200);
    expect(await marca()).toEqual(inicial);
    // Sin la cabecera cuenta como actividad de la persona, igual que el resto de rutas.
    expect((await marco({ cookie })).statusCode).toBe(200);
    expect((await marca()).getTime()).toBeGreaterThan(inicial.getTime());
  });
});
