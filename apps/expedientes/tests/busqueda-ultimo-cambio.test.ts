import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import type { Identidad } from "../src/server/identidad/puerto.js";
import { registrarUltimoCambio } from "../src/server/ultimo-cambio.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import {
  ADMIN1,
  CONSULTA,
  limpiarEstado,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Pie de la búsqueda: «Última modificación por … para el Exp … el …» (EXP-037).
 * Legacy: `Form_FormExpedientesGestion.cls:52-66` (`EstablecerDatos`): solo con el formulario abierto para
 * editar y `EsAdministrador`; sin fila, «Aún sin registrar»; el texto es `UltimoCambio.texto`
 * (`classes/UltimoCambio.cls:48-87`); la fila es la de la persona conectada (`Entorno.cls:293-308` →
 * `constructor.getUltimoCambio`, `constructor.bas:574-619`, `ORDER BY FechaCambio DESC`).
 * Cada valor esperado está escrito a mano.
 */

let bd: BdTemporal;
let app: FastifyInstance;

const URL = "/api/busqueda/ultimo-cambio";
const EXP_A = 9811;
const EXP_B = 9812;
const EXP_C = 9813;
const IDS = [EXP_A, EXP_B, EXP_C];

const lanzadera = { tramitadora1: 0, admin1: 0, consulta3: 0 };
const idWeb = { tramitadora1: 0, consulta3: 0 };

beforeAll(async () => {
  bd = await crearBd();
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  const { rows } = await sql<{ id: number; email: string; lanzadera: number }>`
    SELECT id, email, id_lanzadera AS lanzadera FROM expedientes.usuarios
    WHERE email IN (${TRAMITADORA}, ${ADMIN1}, ${CONSULTA})`.execute(bd.db);
  for (const u of rows) {
    if (u.email === TRAMITADORA) {
      lanzadera.tramitadora1 = u.lanzadera;
      idWeb.tramitadora1 = u.id;
    } else if (u.email === ADMIN1) lanzadera.admin1 = u.lanzadera;
    else {
      lanzadera.consulta3 = u.lanzadera;
      idWeb.consulta3 = u.id;
    }
  }
});
afterAll(async () => {
  await bd.cerrar();
});

beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${IDS}::int[])`.execute(
    bd.db,
  );
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, codexp, codexplargo)
    VALUES (${EXP_A}, 'Pie A', '26/9811', 'EXP-2026-9811'),
           (${EXP_B}, 'Pie B', '26/9812', 'EXP-2026-9812'),
           (${EXP_C}, 'Pie C sin código', NULL, NULL)`.execute(bd.db);
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-14T10:00:00Z"),
  });
});
afterEach(async () => {
  await app.close();
});

const fila = (exp: number, usuario: number | null, fecha: string | null) =>
  sql`INSERT INTO expedientes_legacy.tbultimocambio (idexpediente, fechacambio, idusuariocambio)
    VALUES (${exp}, ${fecha}::timestamp(0), ${usuario})`.execute(bd.db);

const leer = async (email: string) =>
  app.inject({ method: "GET", url: URL, headers: await sesionDe(app, email) });

const MOTIVO = "Comprobar el pie de la búsqueda que ve la persona";
async function comoSujeto(sujeto: number) {
  const headers = await sesionDe(app, ADMIN1);
  const res = await app.inject({
    method: "POST",
    url: "/api/suplantacion",
    headers,
    payload: { sujetoId: sujeto, motivo: MOTIVO, minutos: 30 },
  });
  expect(res.statusCode, res.body).toBe(201);
  return headers;
}

/** Todo lo que el pie podría tocar, para comprobar que leer no escribe. */
const instantanea = async () =>
  JSON.stringify([
    (await sql`SELECT * FROM expedientes_legacy.tbultimocambio ORDER BY id`.execute(bd.db)).rows,
    (
      await sql`SELECT * FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY idexpediente`.execute(bd.db)
    ).rows,
  ]);

describe("GET /api/busqueda/ultimo-cambio", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: URL });
    expect(res.statusCode).toBe(401);
  });

  it("a una tramitadora con fila le da el texto del legacy: nombre, Nº Exp (CodExp) y fecha dd/mm/aaaa con hora H:mm:ss", async () => {
    await fila(EXP_A, lanzadera.tramitadora1, "2026-12-14 09:05:07");
    const antes = await instantanea();
    const res = await leer(TRAMITADORA);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      texto: "Última modificación por Tramitadora 01 para el Exp 26/9811 el 14/12/2026 9:05:07",
    });
    expect(await instantanea()).toBe(antes);
  });

  it("la hora a medianoche no se escribe, como la conversión de fecha a texto de VBA", async () => {
    await fila(EXP_A, lanzadera.tramitadora1, "2026-12-03 00:00:00");
    expect((await leer(TRAMITADORA)).json()).toEqual({
      texto: "Última modificación por Tramitadora 01 para el Exp 26/9811 el 03/12/2026",
    });
  });

  it("lee la fila de la persona conectada, no la última de cualquiera", async () => {
    await fila(EXP_A, lanzadera.tramitadora1, "2026-12-10 08:00:00");
    await fila(EXP_B, lanzadera.admin1, "2026-12-14 10:00:00");
    await fila(EXP_B, lanzadera.consulta3, "2026-12-15 10:00:00");
    expect((await leer(TRAMITADORA)).json()).toEqual({
      texto: "Última modificación por Tramitadora 01 para el Exp 26/9811 el 10/12/2026 8:00:00",
    });
    expect((await leer(ADMIN1)).json()).toEqual({
      texto: "Última modificación por Administradora 01 para el Exp 26/9812 el 14/12/2026 10:00:00",
    });
  });

  it("si la persona tiene varias filas, la de fecha más reciente (ORDER BY FechaCambio DESC)", async () => {
    await fila(EXP_A, lanzadera.tramitadora1, "2026-12-10 08:00:00");
    await fila(EXP_B, lanzadera.tramitadora1, "2026-12-12 23:59:59");
    await fila(EXP_A, lanzadera.tramitadora1, "2026-12-11 12:00:00");
    expect((await leer(TRAMITADORA)).json()).toEqual({
      texto: "Última modificación por Tramitadora 01 para el Exp 26/9812 el 12/12/2026 23:59:59",
    });
  });

  it("sin fila en TbUltimoCambio, «Aún sin registrar»", async () => {
    await fila(EXP_B, lanzadera.admin1, "2026-12-14 10:00:00");
    const antes = await instantanea();
    expect((await leer(TRAMITADORA)).json()).toEqual({ texto: "Aún sin registrar" });
    expect(await instantanea()).toBe(antes);
  });

  it("el técnico (solo lectura) no ve el pie aunque tenga fila", async () => {
    await fila(EXP_A, lanzadera.consulta3, "2026-12-14 09:05:07");
    const res = await leer(CONSULTA);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ texto: null });
  });

  it("el técnico sin fila tampoco ve «Aún sin registrar»", async () => {
    expect((await leer(CONSULTA)).json()).toEqual({ texto: null });
  });

  it("«Ver como» una tramitadora enseña la fila de ella, no la de quien mira", async () => {
    await fila(EXP_A, lanzadera.tramitadora1, "2026-12-10 08:00:00");
    await fila(EXP_B, lanzadera.admin1, "2026-12-14 10:00:00");
    const headers = await comoSujeto(idWeb.tramitadora1);
    const res = await app.inject({ method: "GET", url: URL, headers });
    expect(res.json()).toEqual({
      texto: "Última modificación por Tramitadora 01 para el Exp 26/9811 el 10/12/2026 8:00:00",
    });
  });

  it("«Ver como» un técnico lo oculta, como al propio técnico", async () => {
    await fila(EXP_B, lanzadera.admin1, "2026-12-14 10:00:00");
    const headers = await comoSujeto(idWeb.consulta3);
    const res = await app.inject({ method: "GET", url: URL, headers });
    expect(res.json()).toEqual({ texto: null });
  });

  it("fila con expediente inexistente → «Desconocido»; sin fecha → «Desconocida»; CodExp nulo queda vacío", async () => {
    await fila(777_000_001, lanzadera.tramitadora1, null);
    expect((await leer(TRAMITADORA)).json()).toEqual({
      texto: "Última modificación por Tramitadora 01 para el Exp Desconocido el Desconocida",
    });
    await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    await fila(EXP_C, lanzadera.tramitadora1, "2026-12-14 09:05:07");
    expect((await leer(TRAMITADORA)).json()).toEqual({
      texto: "Última modificación por Tramitadora 01 para el Exp  el 14/12/2026 9:05:07",
    });
  });

  it("el nombre sale de la Lanzadera si la persona consta en ella (Usuario.Nombre de TbUsuariosAplicaciones)", async () => {
    await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, nombre, activado)
      VALUES (${lanzadera.tramitadora1}, 'lanzadera01@ejemplo.invalid', 'Persona Lanzadera 01', -1)`.execute(
      bd.db,
    );
    try {
      await fila(EXP_A, lanzadera.tramitadora1, "2026-12-14 09:05:07");
      expect((await leer(TRAMITADORA)).json()).toEqual({
        texto:
          "Última modificación por Persona Lanzadera 01 para el Exp 26/9811 el 14/12/2026 9:05:07",
      });
    } finally {
      await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones WHERE id = ${lanzadera.tramitadora1}`.execute(
        bd.db,
      );
    }
  });

  it("se refresca tras cada cambio de la persona: la lectura siguiente trae el último", async () => {
    await fila(EXP_A, lanzadera.tramitadora1, "2026-12-10 08:00:00");
    const primero = (await leer(TRAMITADORA)).json().texto;
    expect(primero).toBe(
      "Última modificación por Tramitadora 01 para el Exp 26/9811 el 10/12/2026 8:00:00",
    );
    const identidad = {
      usuarioId: String(idWeb.tramitadora1),
      nombre: "Tramitadora 01",
      perfil: "Tramitación",
      esAdmin: false,
      idLanzadera: lanzadera.tramitadora1,
      usuarioRed: "tramitadora01",
    } satisfies Identidad;
    await registrarUltimoCambio(bd.db, EXP_B, identidad, new Date("2026-12-14T10:15:30Z"), {
      warn: () => {},
    });
    expect((await leer(TRAMITADORA)).json()).toEqual({
      texto: "Última modificación por Tramitadora 01 para el Exp 26/9812 el 14/12/2026 11:15:30",
    });
  });
});
