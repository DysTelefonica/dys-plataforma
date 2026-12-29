import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN1, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

const URL = "/api/preferencias/mostrar-estado";
const SOLO_LECTURA = { error: "Solo lectura: estás viendo como otra persona" };
const SIN_USUARIO_RED = {
  error: "Tu usuario no tiene un usuario de red asociado: no se puede guardar «Mostrar estado».",
};
const MOTIVO = "Incidencia: no ve el expediente de su responsable";
const MOTIVO_ACTUAR = "Reproducir el error con su perfil exacto";
const T = "expedientes_legacy.tbconfmostrarestado" as const;

let bd: BdTemporal;
let app: FastifyInstance;

beforeAll(async () => {
  bd = await crearBd();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  await bd.db.deleteFrom(T).execute();
  app = await crearApp(bd);
});
afterEach(async () => {
  await app.close();
});

type Cabeceras = { cookie: string } & Record<string, string>;
const leer = (headers: Cabeceras) => app.inject({ method: "GET", url: URL, headers });
const guardar = (headers: Cabeceras, payload: unknown) =>
  app.inject({ method: "PUT", url: URL, headers, payload: payload as object });
const filas = () =>
  bd.db.selectFrom(T).select(["usuariored", "mostrarestado"]).orderBy("id").execute();
const idDe = async (email: string) =>
  (
    await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", email)
      .executeTakeFirstOrThrow()
  ).id;

async function martaComoTramitadora(): Promise<Cabeceras> {
  const headers = await sesionDe(app, ADMIN1);
  const res = await app.inject({
    method: "POST",
    url: "/api/suplantacion",
    headers,
    payload: { sujetoId: await idDe(TRAMITADORA), motivo: MOTIVO, minutos: 30 },
  });
  expect(res.statusCode).toBe(201);
  return headers;
}

describe("/api/preferencias/mostrar-estado", () => {
  it("sin sesión responde 401 y no escribe", async () => {
    expect((await app.inject({ method: "GET", url: URL })).statusCode).toBe(401);
    const res = await app.inject({
      method: "PUT",
      url: URL,
      headers: { "sec-fetch-site": "same-origin" },
      payload: { mostrarEstado: false },
    });
    expect(res.statusCode).toBe(401);
    expect(await filas()).toEqual([]);
  });

  it("sin fila, el valor por defecto es Sí (como el legacy) y leer no escribe", async () => {
    const res = await leer(await sesionDe(app, TRAMITADORA));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ mostrarEstado: true, guardado: false });
    expect(await filas()).toEqual([]);
  });

  it("guardado indica si la persona tiene fila; guardar «Sí» tras leer sin fila la crea (como el legacy al abrir)", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    expect((await leer(headers)).json()).toEqual({ mostrarEstado: true, guardado: false });
    expect(await filas()).toEqual([]);
    const res = await guardar(headers, { mostrarEstado: true });
    expect(res.json()).toEqual({ mostrarEstado: true, guardado: true });
    expect(await filas()).toEqual([{ usuariored: "tramitadora01", mostrarestado: "Sí" }]);
    expect((await leer(headers)).json()).toEqual({ mostrarEstado: true, guardado: true });
  });

  it("una fila con MostrarEstado nulo se lee como No (solo «Sí» es Sí)", async () => {
    await bd.db
      .insertInto(T)
      .values({ usuariored: "tramitadora01", mostrarestado: null })
      .execute();
    const res = await leer(await sesionDe(app, TRAMITADORA));
    expect(res.json()).toEqual({ mostrarEstado: false, guardado: true });
  });

  it("guardar el mismo valor no reescribe la fila (como el legacy)", async () => {
    await bd.db
      .insertInto(T)
      .values({ usuariored: "tramitadora01", mostrarestado: "No" })
      .execute();
    const xmin = async () =>
      (await sql<{ x: string }>`SELECT xmin::text AS x FROM ${sql.table(T)}`.execute(bd.db)).rows;
    const antes = await xmin();
    const res = await guardar(await sesionDe(app, TRAMITADORA), { mostrarEstado: false });
    expect(res.statusCode).toBe(200);
    expect(await xmin()).toEqual(antes);
  });

  it("guardar No y leer devuelve No; la fila lleva el usuario de red de la persona y 'No'", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    const res = await guardar(headers, { mostrarEstado: false });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ mostrarEstado: false, guardado: true });
    expect((await leer(headers)).json()).toMatchObject({ mostrarEstado: false });
    expect(await filas()).toEqual([{ usuariored: "tramitadora01", mostrarestado: "No" }]);
  });

  it("volver a Sí actualiza la misma fila con 'Sí', sin duplicarla", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    await guardar(headers, { mostrarEstado: false });
    await guardar(headers, { mostrarEstado: true });
    expect(await filas()).toEqual([{ usuariored: "tramitadora01", mostrarestado: "Sí" }]);
    expect((await leer(headers)).json()).toMatchObject({ mostrarEstado: true });
  });

  it("compara el usuario de red sin distinguir mayúsculas: lee y actualiza la fila existente", async () => {
    await bd.db
      .insertInto(T)
      .values({ usuariored: "Tramitadora01", mostrarestado: "No" })
      .execute();
    const headers = await sesionDe(app, TRAMITADORA);
    expect((await leer(headers)).json()).toMatchObject({ mostrarEstado: false });
    await guardar(headers, { mostrarEstado: true });
    expect(await filas()).toEqual([{ usuariored: "Tramitadora01", mostrarestado: "Sí" }]);
  });

  it("solo cambia la fila de esa persona", async () => {
    await bd.db
      .insertInto(T)
      .values([
        { usuariored: "administradora01", mostrarestado: "Sí" },
        { usuariored: "otra.persona", mostrarestado: "No" },
      ])
      .execute();
    await guardar(await sesionDe(app, TRAMITADORA), { mostrarEstado: false });
    expect(await filas()).toEqual([
      { usuariored: "administradora01", mostrarestado: "Sí" },
      { usuariored: "otra.persona", mostrarestado: "No" },
      { usuariored: "tramitadora01", mostrarestado: "No" },
    ]);
    expect((await leer(await sesionDe(app, ADMIN1))).json()).toMatchObject({ mostrarEstado: true });
  });

  it("con filas duplicadas (legacy) actualiza solo la primera, como el DAO", async () => {
    await bd.db
      .insertInto(T)
      .values([
        { usuariored: "tramitadora01", mostrarestado: "Sí" },
        { usuariored: "TRAMITADORA01", mostrarestado: "Sí" },
      ])
      .execute();
    await guardar(await sesionDe(app, TRAMITADORA), { mostrarEstado: false });
    expect(await filas()).toEqual([
      { usuariored: "tramitadora01", mostrarestado: "No" },
      { usuariored: "TRAMITADORA01", mostrarestado: "Sí" },
    ]);
  });

  it("rechaza un cuerpo no válido con 400 y no escribe", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    for (const cuerpo of [{}, { mostrarEstado: "No" }, { mostrarEstado: null }]) {
      expect((await guardar(headers, cuerpo)).statusCode).toBe(400);
    }
    expect(await filas()).toEqual([]);
  });

  it("«Ver como» lee el valor del sujeto pero no puede guardar", async () => {
    await bd.db
      .insertInto(T)
      .values({ usuariored: "tramitadora01", mostrarestado: "No" })
      .execute();
    const headers = await martaComoTramitadora();
    expect((await leer(headers)).json()).toMatchObject({ mostrarEstado: false });
    const res = await guardar(headers, { mostrarEstado: true });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(SOLO_LECTURA);
    expect(await filas()).toEqual([{ usuariored: "tramitadora01", mostrarestado: "No" }]);
  });

  it("«Actuar como» guarda en la fila del sujeto, con la confirmación", async () => {
    const headers = await martaComoTramitadora();
    const escalar = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: { motivo: MOTIVO_ACTUAR },
    });
    expect(escalar.statusCode).toBe(200);
    expect((await guardar(headers, { mostrarEstado: false })).statusCode).toBe(428);
    expect(await filas()).toEqual([]);
    const res = await guardar({ ...headers, "x-confirmar-actuar": "1" }, { mostrarEstado: false });
    expect(res.statusCode).toBe(200);
    expect(await filas()).toEqual([{ usuariored: "tramitadora01", mostrarestado: "No" }]);
  });

  it("sin usuario de red: leer da el valor por defecto (Sí) y guardar responde 409 sin escribir", async () => {
    await bd.db
      .updateTable("expedientes.usuarios")
      .set({ usuario_red: null })
      .where("email", "=", TRAMITADORA)
      .execute();
    const headers = await sesionDe(app, TRAMITADORA);
    expect((await leer(headers)).json()).toMatchObject({ mostrarEstado: true });
    const res = await guardar(headers, { mostrarEstado: false });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual(SIN_USUARIO_RED);
    expect(await filas()).toEqual([]);
  });
});
