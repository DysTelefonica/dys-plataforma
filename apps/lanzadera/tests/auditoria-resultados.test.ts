import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import {
  crearApp,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";

/* `auditoria` guarda el inicio de cada petición y no se modifica; lo que pasa después se añade en `auditoria_resultados`. */

const MOTIVO = "Comprobar el registro de la petición";
const AHORA = new Date("2030-03-01T10:00:00Z");

const rutasDePrueba: FastifyPluginAsync = async (instancia) => {
  instancia.put("/api/pruebas/hecha", async () => ({ ok: true }));
  instancia.put("/api/pruebas/rechazada", async (_request, reply) =>
    reply.code(409).send({ error: "No se puede." }),
  );
};

let app: FastifyInstance;
let db: Kysely<Database>;
let memoria: ReturnType<typeof registroEnMemoria>;
let headers: { cookie: string };

beforeEach(async () => {
  await limpiarSuplantaciones();
  db = createDb(loadDatabaseUrl());
  memoria = registroEnMemoria();
  app = await crearApp(
    () => AHORA,
    undefined,
    [rutasDePrueba],
    undefined,
    undefined,
    memoria.logger,
  );
  headers = await sesionDe(app, MARTA);
});
afterEach(async () => {
  await sql`drop trigger if exists falla_resultado on lanzadera.auditoria_resultados`.execute(db);
  await sql`drop function if exists lanzadera.falla_resultado()`.execute(db);
  await app.close();
  await db.destroy();
});

const post = (url: string, payload?: object) =>
  app.inject({ method: "POST", url, headers, payload });
const escribir = (cual: "hecha" | "rechazada") =>
  app.inject({
    method: "PUT",
    url: `/api/pruebas/${cual}`,
    headers: { ...headers, "x-confirmar-actuar": "1" },
  });
const historial = async () => {
  const res = await app.inject({ method: "GET", url: "/api/suplantaciones", headers });
  expect(res.statusCode).toBe(200);
  return res.json().suplantaciones as Record<string, unknown>[];
};
async function actuarComoLucia() {
  const { id: sujetoId } = await db
    .selectFrom("usuarios")
    .select("id")
    .where("email", "=", LUCIA)
    .executeTakeFirstOrThrow();
  const inicio = await post("/api/suplantacion", { sujetoId, motivo: MOTIVO, minutos: 30 });
  expect(inicio.statusCode).toBe(201);
  expect((await post("/api/suplantacion/actuar", { motivo: MOTIVO })).statusCode).toBe(200);
}
async function salir() {
  const res = await post("/api/suplantacion/salir");
  expect(res.statusCode).toBe(200);
  return res.json() as Record<string, unknown>;
}
/** Una escritura como la anota la versión anterior: inserta la fila y la completa después, si llega a responder. */
async function escrituraAntigua(resultado: number | null) {
  const s = await db
    .selectFrom("suplantaciones")
    .select(["id", "actor_id", "sujeto_id"])
    .where("fin_real", "is", null)
    .executeTakeFirstOrThrow();
  const detalle = { modo: "actuar", escritura: true };
  const { id } = await db
    .insertInto("auditoria")
    .values({
      momento: AHORA,
      actor_id: s.actor_id,
      sujeto_id: s.sujeto_id,
      suplantacion_id: s.id,
      metodo: "PUT",
      ruta: "/api/pruebas/antigua",
      ip: "127.0.0.1",
      resultado: null,
      detalle,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (resultado === null) return;
  await db.updateTable("auditoria").set({ resultado, detalle }).where("id", "=", id).execute();
}

describe("lo que se anota de cada petición", () => {
  it("el inicio se queda como estaba; el evento y la respuesta son filas nuevas", async () => {
    await actuarComoLucia();
    await escribir("hecha");
    await salir();
    const anotado = async (ruta: string) => {
      const inicio = await db
        .selectFrom("auditoria")
        .select(["id", "resultado", "detalle"])
        .where("ruta", "=", ruta)
        .executeTakeFirstOrThrow();
      const despues = await db
        .selectFrom("auditoria_resultados")
        .select(["momento", "resultado", "detalle"])
        .where("auditoria_id", "=", inicio.id)
        .orderBy("id")
        .execute();
      return { inicio: [inicio.resultado, inicio.detalle], despues };
    };
    const escritura = { modo: "actuar", escritura: true };
    expect(await anotado("/api/pruebas/hecha")).toEqual({
      inicio: [null, escritura],
      despues: [{ momento: AHORA, resultado: 200, detalle: escritura }],
    });
    expect(await anotado("/api/suplantacion/actuar")).toEqual({
      inicio: [null, { modo: "ver" }],
      despues: [
        { momento: AHORA, resultado: null, detalle: { evento: "actuar", motivo: MOTIVO } },
        {
          momento: AHORA,
          resultado: 200,
          detalle: { modo: "ver", evento: "actuar", motivo: MOTIVO },
        },
      ],
    });
    expect(await anotado("/api/suplantacion/salir")).toEqual({
      inicio: [null, { modo: "actuar" }],
      despues: [
        { momento: AHORA, resultado: null, detalle: { evento: "salir" } },
        { momento: AHORA, resultado: 200, detalle: { modo: "actuar", evento: "salir" } },
      ],
    });
  });

  it("los resultados no se modifican, ni se borran, ni se repiten", async () => {
    await actuarComoLucia();
    await escribir("hecha");
    const filas = () => db.selectFrom("auditoria_resultados").selectAll().orderBy("id").execute();
    const antes = await filas();
    expect(antes.length).toBeGreaterThan(0);
    for (const orden of [
      "UPDATE lanzadera.auditoria_resultados SET resultado = 500",
      "DELETE FROM lanzadera.auditoria_resultados",
      "TRUNCATE lanzadera.auditoria_resultados",
    ])
      await expect(sql.raw(orden).execute(db), orden).rejects.toThrow(/solo admite inserciones/);
    await expect(
      sql`INSERT INTO lanzadera.auditoria_resultados (auditoria_id, momento, resultado, detalle)
        SELECT auditoria_id, momento, 500, detalle FROM lanzadera.auditoria_resultados
        WHERE resultado IS NOT NULL`.execute(db),
    ).rejects.toThrow(/auditoria_resultados_una_respuesta/);
    expect(await filas()).toEqual(antes);
  });

  it("el aviso a la persona se retira si la petición se rechaza y se queda si se hace", async () => {
    await actuarComoLucia();
    const avisos = async () =>
      (await db.selectFrom("avisos_usuario").select("texto").execute()).map((a) => a.texto);
    expect((await escribir("rechazada")).statusCode).toBe(409);
    expect(await avisos()).toEqual([]);
    expect((await escribir("hecha")).statusCode).toBe(200);
    expect(await avisos()).toEqual([expect.stringContaining("/api/pruebas/hecha")]);
  });
});

describe("historial y resumen de salida", () => {
  it("las filas de la versión anterior y las nuevas cuentan igual", async () => {
    await actuarComoLucia();
    await escribir("hecha");
    await escribir("rechazada");
    const resumenNuevo = await salir();
    await actuarComoLucia();
    await escrituraAntigua(200);
    await escrituraAntigua(409);
    const resumenAntiguo = await salir();

    expect(resumenNuevo).toMatchObject({ escrituras: 1 });
    expect(resumenAntiguo).toEqual(resumenNuevo);
    const [antigua, nueva] = await historial();
    expect(nueva).toMatchObject({ escriturasSinResultado: 0 });
    expect(antigua).toEqual({ ...nueva, id: antigua?.id });
  });

  it("si no se puede anotar el resultado, la respuesta es la misma, queda en el registro y el historial lo dice", async () => {
    await actuarComoLucia();
    await escribir("hecha");
    await sql`create function lanzadera.falla_resultado() returns trigger language plpgsql as $$ begin raise exception 'resultado caido'; end $$`.execute(
      db,
    );
    await sql`create trigger falla_resultado before insert on lanzadera.auditoria_resultados for each row execute function lanzadera.falla_resultado()`.execute(
      db,
    );
    const res = await escribir("hecha");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(memoria.lineas.join("")).toContain("no se pudo completar la auditoría de la petición");
    await sql`drop trigger falla_resultado on lanzadera.auditoria_resultados`.execute(db);
    // Otra de la versión anterior que tampoco terminó.
    await escrituraAntigua(null);

    expect(await salir()).toMatchObject({ escrituras: 1 });
    expect(await historial()).toEqual([expect.objectContaining({ escriturasSinResultado: 2 })]);
  });
});
