import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import { ADMIN1, CONSULTA, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * RegistrarUltimoCambio tras cada escritura de las empresas (ExpedienteSuministradorServicio.cls:70/75,
 * :132/135, :268/269; UltimoCambioOperaciones.cls:35-110): una fila por persona en TbUltimoCambio y la
 * creación o el último cambio en TbExpedientes, todo después de confirmar la escritura.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
/** Reloj de la app: invierno (UTC+1) por defecto; las pruebas lo mueven. */
let ahora: Date;

const EXP = 9101;
const OTRO = 9102;
const ALFA = 9101;
const BETA = 9102;

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, codexp, contratistaprincipal)
    VALUES (${EXP}, 'Último cambio', 'UC/1', 'No'), (${OTRO}, 'Otro', 'UC/2', 'No')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbsuministradores
      (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
    VALUES (${ALFA}, 'Alfa', 'B99910001', 'ALFA', 'No'), (${BETA}, 'Beta', 'B99910002', 'BETA', 'No')`.execute(
    bd.db,
  );
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores
    WHERE idexpediente IN (${EXP}, ${OTRO})`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
  await sql`UPDATE expedientes_legacy.tbexpedientes
    SET fechacreacion = NULL, idusuariocreacion = NULL,
        fechaultimocambio = NULL, idusuarioultimocambio = NULL
    WHERE idexpediente IN (${EXP}, ${OTRO})`.execute(bd.db);
  ahora = new Date("2026-12-14T10:00:00Z");
  app = await crearApp(bd, { ahora: () => ahora });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await sql`DROP TRIGGER IF EXISTS uc_fallo ON expedientes_legacy.tbultimocambio`.execute(bd.db);
  await app.close();
});

const idLanzadera = async (email: string) =>
  (
    await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id_lanzadera")
      .where("email", "=", email)
      .executeTakeFirstOrThrow()
  ).id_lanzadera as number;

const url = (exp: number, rel?: number) =>
  `/api/expedientes/${exp}/suministradores${rel === undefined ? "" : `/${rel}`}`;
const poner = (exp: number, sup: number, headers: Record<string, string> = cookie) =>
  app.inject({
    method: "POST",
    url: url(exp),
    headers,
    payload: { idsuministrador: sup, idpadre: null },
  });
const mover = (exp: number, rel: number, idpadre: number | null, headers = cookie) =>
  app.inject({ method: "PATCH", url: url(exp, rel), headers, payload: { idpadre } });
const quitar = (exp: number, rel: number, headers = cookie) =>
  app.inject({ method: "DELETE", url: url(exp, rel), headers });

const relDe = async (exp: number, sup: number) =>
  (
    await sql<{ id: number }>`SELECT idexpedientesuministrador AS id
      FROM expedientes_legacy.tbexpedientessuministradores
      WHERE idexpediente = ${exp} AND idsuministrador = ${sup}`.execute(bd.db)
  ).rows[0]?.id as number;

async function filas() {
  return (
    await sql<{ idexpediente: number; fecha: string | null; usuario: number | null }>`
      SELECT idexpediente, to_char(fechacambio, 'YYYY-MM-DD HH24:MI:SS') AS fecha,
             idusuariocambio AS usuario
      FROM expedientes_legacy.tbultimocambio ORDER BY id`.execute(bd.db)
  ).rows;
}
async function cabecera(exp = EXP) {
  return (
    await sql<{
      creacion: string | null;
      usuarioCreacion: string | null;
      cambio: string | null;
      usuarioCambio: string | null;
    }>`SELECT to_char(fechacreacion, 'YYYY-MM-DD HH24:MI:SS') AS creacion,
              idusuariocreacion AS "usuarioCreacion",
              to_char(fechaultimocambio, 'YYYY-MM-DD HH24:MI:SS') AS cambio,
              idusuarioultimocambio AS "usuarioCambio"
       FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${exp}`.execute(bd.db)
  ).rows[0];
}
const SIN_CABECERA = { creacion: null, usuarioCreacion: null, cambio: null, usuarioCambio: null };

describe("registrar el último cambio tras escribir las empresas", () => {
  it("colocar crea la fila de la persona (hora de Madrid sin zona) y, sin creación, rellena la creación", async () => {
    const tramitadora1 = await idLanzadera(TRAMITADORA);
    expect((await poner(EXP, ALFA)).statusCode).toBe(201);
    expect(await filas()).toEqual([
      { idexpediente: EXP, fecha: "2026-12-14 11:00:00", usuario: tramitadora1 },
    ]);
    expect(await cabecera()).toEqual({
      ...SIN_CABECERA,
      creacion: "2026-12-14 11:00:00",
      usuarioCreacion: String(tramitadora1),
    });
  });

  it("con la creación ya informada, rellena el último cambio y no toca la creación", async () => {
    const tramitadora1 = await idLanzadera(TRAMITADORA);
    await sql`UPDATE expedientes_legacy.tbexpedientes
      SET fechacreacion = '2026-01-02 03:04:05', idusuariocreacion = '77' WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );
    ahora = new Date("2026-07-01T10:00:00Z"); // verano: UTC+2
    expect((await poner(EXP, ALFA)).statusCode).toBe(201);
    expect(await cabecera()).toEqual({
      creacion: "2026-01-02 03:04:05",
      usuarioCreacion: "77",
      cambio: "2026-07-01 12:00:00",
      usuarioCambio: String(tramitadora1),
    });
    expect((await filas())[0]?.fecha).toBe("2026-07-01 12:00:00");
  });

  it("mover y borrar actualizan la misma fila de la persona, sin historial", async () => {
    const tramitadora1 = await idLanzadera(TRAMITADORA);
    await poner(EXP, ALFA);
    await poner(EXP, BETA);
    await poner(OTRO, ALFA);
    expect(await filas()).toHaveLength(1);

    ahora = new Date("2026-12-14T11:30:00Z");
    const alfa = await relDe(EXP, ALFA);
    const beta = await relDe(EXP, BETA);
    expect((await mover(EXP, beta, alfa)).statusCode).toBe(200);
    expect(await filas()).toEqual([
      { idexpediente: EXP, fecha: "2026-12-14 12:30:00", usuario: tramitadora1 },
    ]);

    ahora = new Date("2026-12-14T12:45:00Z");
    expect((await quitar(OTRO, await relDe(OTRO, ALFA))).statusCode).toBe(200);
    expect(await filas()).toEqual([
      { idexpediente: OTRO, fecha: "2026-12-14 13:45:00", usuario: tramitadora1 },
    ]);
  });

  it("dos personas distintas tienen dos filas", async () => {
    const tramitadora1 = await idLanzadera(TRAMITADORA);
    const admin1 = await idLanzadera(ADMIN1);
    await poner(EXP, ALFA);
    await poner(OTRO, ALFA, await sesionDe(app, ADMIN1));
    const f = await filas();
    expect(f.map((x) => [x.idexpediente, x.usuario])).toEqual([
      [EXP, tramitadora1],
      [OTRO, admin1],
    ]);
  });

  it("«Actuar como» registra al sujeto, no al administrador", async () => {
    const tramitadora1 = await idLanzadera(TRAMITADORA);
    const headers = await sesionDe(app, ADMIN1);
    const { id } = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: id, motivo: "Corregir las empresas de un expediente", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    const actuar = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: { motivo: "Corregir las empresas de un expediente" },
    });
    expect(actuar.statusCode, actuar.body).toBe(200);
    const res = await poner(EXP, ALFA, { ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode, res.body).toBe(201);
    expect((await filas()).map((x) => x.usuario)).toEqual([tramitadora1]);
    expect((await cabecera())?.usuarioCreacion).toBe(String(tramitadora1));
  });

  it("las escrituras rechazadas no registran nada", async () => {
    await poner(EXP, ALFA);
    await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    await sql`UPDATE expedientes_legacy.tbexpedientes SET fechacreacion = NULL, idusuariocreacion = NULL
      WHERE idexpediente IN (${EXP}, ${OTRO})`.execute(bd.db);
    const consulta = await sesionDe(app, CONSULTA);
    const alfa = await relDe(EXP, ALFA);
    const resultados = [
      (await poner(EXP, ALFA, consulta)).statusCode, // 403
      (await poner(999999, ALFA)).statusCode, // 404 expediente
      (await poner(EXP, 424242)).statusCode, // 404 empresa
      (await poner(EXP, ALFA)).statusCode, // 409 duplicada
      (await quitar(EXP, 424242)).statusCode, // 404 relación
      (await mover(EXP, alfa, alfa)).statusCode, // 409 ciclo
      (
        await app.inject({
          method: "POST",
          url: url(EXP),
          headers: { "sec-fetch-site": "same-origin" },
          payload: {},
        })
      ).statusCode, // 401
      (await app.inject({ method: "POST", url: url(EXP), headers: cookie, payload: {} }))
        .statusCode, // 400
    ];
    expect(resultados).toEqual([403, 404, 404, 409, 404, 409, 401, 400]);
    expect(await filas()).toEqual([]);
    expect(await cabecera()).toEqual(SIN_CABECERA);
  });

  it("sin idLanzadera la escritura se confirma y no se registra nada", async () => {
    await sql`UPDATE expedientes.usuarios SET id_lanzadera = NULL WHERE email = ${TRAMITADORA}`.execute(
      bd.db,
    );
    const res = await poner(EXP, ALFA);
    expect(res.statusCode, res.body).toBe(201);
    expect(await relDe(EXP, ALFA)).toBeGreaterThan(0);
    expect(await filas()).toEqual([]);
    expect(await cabecera()).toEqual(SIN_CABECERA);
  });

  it("si el registro falla, la escritura ya confirmada no se deshace", async () => {
    await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.uc_fallo() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`.execute(bd.db);
    await sql`CREATE TRIGGER uc_fallo BEFORE INSERT ON expedientes_legacy.tbultimocambio
      FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.uc_fallo()`.execute(bd.db);
    try {
      const res = await poner(EXP, ALFA);
      expect(res.statusCode, res.body).toBe(201);
      expect(await relDe(EXP, ALFA)).toBeGreaterThan(0);
      expect(await filas()).toEqual([]);
    } finally {
      await sql`DROP TRIGGER IF EXISTS uc_fallo ON expedientes_legacy.tbultimocambio`.execute(
        bd.db,
      );
      await sql`DROP FUNCTION IF EXISTS expedientes_legacy.uc_fallo()`.execute(bd.db);
    }
  });
});
