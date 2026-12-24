import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  quitarPermisos,
  sesionDe,
} from "./helpers.js";

const EXPEDIENTES = 19;
const CONDOR = 23;

let carpeta: string;
let claves: ClavesPase;
let app: FastifyInstance;
let ahora: Date;
let ids: { lucia: number; marta: number };

beforeAll(async () => {
  carpeta = mkdtempSync(join(tmpdir(), "entrada-"));
  await crearClaves(carpeta);
  claves = await cargarClaves(carpeta);
});
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));
beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  await limpiarSuplantaciones();
  app = await crearApp(() => ahora, undefined, undefined, claves);
  await quitarPermisos(LUCIA);
  await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
  await fijarPermisos(LUCIA, CONDOR, { esusuariotecnico: "Sí" });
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
  ids = { lucia: await idDe(LUCIA), marta: await idDe(MARTA) };
});
afterEach(() => app.close());

const puerta = async (
  cookie: string | undefined,
  aplicacion = "expedientes",
  metodo = "GET",
  extra: Record<string, string> = {},
) =>
  (
    await app.inject({
      url: "/api/interno/pase",
      headers: {
        ...(cookie ? { cookie } : {}),
        "x-puerta-aplicacion": aplicacion,
        "x-puerta-metodo": metodo,
        ...extra,
      },
    })
  ).statusCode;
const filas = () =>
  conBd((db) =>
    db
      .selectFrom("entradas_aplicacion")
      .select(["aplicacion", "actor_id", "sujeto_id", "suplantacion_id", "resultado"])
      .orderBy("id")
      .execute(),
  );
const propia = (actor_id: number, aplicacion: string, resultado = "entrada") => ({
  aplicacion,
  actor_id,
  sujeto_id: null,
  suplantacion_id: null,
  resultado,
});

describe("entrada en nombre propio", () => {
  it("anota una vez cada aplicación por sesión, con su momento", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    expect(await puerta(cookie)).toBe(204);
    ahora = new Date("2030-03-01T10:05:00Z");
    for (const metodo of ["GET", "POST"]) {
      expect(await puerta(cookie, "expedientes", metodo)).toBe(204);
    }
    expect(await puerta(cookie, "condor")).toBe(204);
    expect(await filas()).toEqual([propia(ids.lucia, "expedientes"), propia(ids.lucia, "condor")]);
    const momentos = await conBd((db) =>
      db.selectFrom("entradas_aplicacion").select("momento").orderBy("id").execute(),
    );
    expect(momentos[0]?.momento).toEqual(new Date("2030-03-01T10:00:00Z"));

    const { cookie: otra } = await sesionDe(app, LUCIA);
    expect(await puerta(otra)).toBe(204);
    expect(await filas()).toHaveLength(3);
  });

  it("muchas peticiones a la vez dejan una sola fila y todas reciben el pase", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    const estados = await Promise.all(Array.from({ length: 12 }, () => puerta(cookie)));
    expect(new Set(estados)).toEqual(new Set([204]));
    expect(await filas()).toEqual([propia(ids.lucia, "expedientes")]);
  });

  it("anota el rechazo una vez, y también la entrada si después se le da permiso", async () => {
    await quitarPermisos(LUCIA);
    const { cookie } = await sesionDe(app, LUCIA);
    expect(await puerta(cookie)).toBe(403);
    expect(await puerta(cookie)).toBe(403);
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
    expect(await puerta(cookie)).toBe(204);
    expect(await filas()).toEqual([
      propia(ids.lucia, "expedientes", "sin_acceso"),
      propia(ids.lucia, "expedientes"),
    ]);
  });

  it("sin sesión o con una aplicación desconocida no anota nada", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    expect(await puerta(undefined)).toBe(401);
    expect(await puerta(cookie, "desconocida")).toBe(400);
    expect(await filas()).toEqual([]);
  });

  it("lo anotado no se puede modificar, borrar ni vaciar", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    expect(await puerta(cookie)).toBe(204);
    const antes = await filas();
    expect(antes).toHaveLength(1);
    for (const orden of [
      sql`UPDATE lanzadera.entradas_aplicacion SET resultado = 'sin_acceso'`,
      sql`DELETE FROM lanzadera.entradas_aplicacion`,
      sql`TRUNCATE lanzadera.entradas_aplicacion`,
      sql`TRUNCATE lanzadera.suplantaciones CASCADE`,
    ]) {
      await expect(conBd((db) => orden.execute(db))).rejects.toThrow("solo admite inserciones");
    }
    expect(await filas()).toEqual(antes);
  });

  it("si no se puede anotar, no hay pase", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    const renombrar = (de: string, a: string) =>
      conBd((db) => sql`ALTER TABLE lanzadera.${sql.ref(de)} RENAME TO ${sql.ref(a)}`.execute(db));
    await renombrar("entradas_aplicacion", "entradas_apartada");
    try {
      expect(await puerta(cookie)).toBe(500);
    } finally {
      await renombrar("entradas_apartada", "entradas_aplicacion");
    }
  });
});

describe("entrada durante una suplantación", () => {
  let cookie: string;
  const post = async (url: string, payload: object = {}) => {
    const r = await app.inject({ method: "POST", url, headers: { cookie }, payload });
    expect(r.statusCode).toBeLessThan(300);
  };
  const suplantar = () =>
    post("/api/suplantacion", { sujetoId: ids.lucia, motivo: "Comprobar la entrada", minutos: 15 });
  const enCurso = async () =>
    (
      await conBd((db) =>
        db.selectFrom("suplantaciones").select("id").orderBy("id", "desc").execute(),
      )
    )[0]?.id;
  const como = (
    suplantacion_id: number | undefined,
    aplicacion: string,
    resultado = "entrada",
  ) => ({
    aplicacion,
    actor_id: ids.marta,
    sujeto_id: ids.lucia,
    suplantacion_id,
    resultado,
  });

  beforeEach(async () => {
    cookie = (await sesionDe(app, MARTA)).cookie;
  });

  it("una fila por suplantación y aplicación, con las dos personas", async () => {
    expect(await puerta(cookie)).toBe(204);
    await suplantar();
    const primera = await enCurso();
    for (let i = 0; i < 3; i += 1) expect(await puerta(cookie)).toBe(204);
    expect(await puerta(cookie, "condor")).toBe(204);
    await post("/api/suplantacion/actuar", { motivo: "Comprobar la entrada" });
    expect(await puerta(cookie)).toBe(204);
    await post("/api/suplantacion/salir");
    await suplantar();
    const segunda = await enCurso();
    expect(segunda).not.toBe(primera);
    expect(await puerta(cookie)).toBe(204);
    expect(await filas()).toEqual([
      propia(ids.marta, "expedientes"),
      como(primera, "expedientes"),
      como(primera, "condor"),
      como(segunda, "expedientes"),
    ]);
  });

  it("anota los rechazos: escribir en «ver», sin acceso y con la suplantación terminada", async () => {
    await suplantar();
    const id = await enCurso();
    expect(await puerta(cookie, "expedientes", "POST")).toBe(403);
    expect(await puerta(cookie, "expedientes", "DELETE")).toBe(403);
    await quitarPermisos(LUCIA);
    expect(await puerta(cookie)).toBe(403);
    await post("/api/suplantacion/salir");
    expect(await puerta(cookie, "expedientes", "POST", { "x-confirmar-actuar": "1" })).toBe(403);
    expect(await filas()).toEqual([
      como(id, "expedientes", "solo_lectura"),
      como(id, "expedientes", "sin_acceso"),
      propia(ids.marta, "expedientes", "suplantacion_terminada"),
    ]);
  });
});
