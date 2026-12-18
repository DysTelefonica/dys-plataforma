import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { limpiarEstado, SESSION_SECRET, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Avisos a E2E de Suministradores y de Cambiar Tipo (odd/tasks/e2e-exportador.md T8, L27), con los
 * adaptadores reales y una carpeta temporal.
 *  - ExpedienteSuministradorServicio.cls:77, :136, :270: tras confirmar colocar, mover y quitar, el legacy
 *    llama a NotificarCambioE2E con el id del expediente.
 *  - ExpedienteOperaciones.cls:2065-2074: Cambiar Tipo avisa por familia (NotificarCambioE2EPorFamilia,
 *    modNotifyChangeE2E.bas:186-248) con el expediente (familia nueva) y su padre anterior, si cambió:
 *    una vez por familia, con el primer miembro enlazado de cada raíz.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let carpeta: string;

const INSTANTE = new Date("2026-12-14T10:00:00Z");
const SECUENCIA = "expedientes_legacy.tbe2ecola_ordinale2e_seq";

// Suministradores: familia enlazada RAIZ/HIJO y un expediente libre.
const RAIZ = 9701;
const HIJO = 9702;
const LIBRE = 9703;
// Cambiar Tipo: AM_A con los basados BAS_1 y BAS_2 y un lote LOTE_A; AM_B aparte; IND suelto y sin enlazar.
const AM_A = 9711;
const BAS_1 = 9712;
const BAS_2 = 9713;
const LOTE_A = 9714;
const AM_B = 9715;
const IND = 9716;
const IDS = [RAIZ, HIJO, LIBRE, AM_A, BAS_1, BAS_2, LOTE_A, AM_B, IND];
const EMPRESA = 9701;
const EMPRESA_2 = 9702;

type Flags = [esam: string, eslote: string, esbasado: string, esexpediente: string];
const F_AM: Flags = ["Sí", "No", "No", "No"];
const F_LOTE: Flags = ["No", "Sí", "No", "No"];
const F_BASADO: Flags = ["No", "No", "Sí", "No"];
const F_IND: Flags = ["No", "No", "No", "Sí"];

async function crear(id: number, padre: number | null, f: Flags = F_IND) {
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente, tipo)
    VALUES (${id}, ${padre}, ${`Título ${id}`}, ${`EXP/${id}`}, ${`EXP${id}`},
            ${f[0]}, ${f[1]}, ${f[2]}, ${f[3]}, 'Acuerdo Marco')`.execute(bd.db);
}

async function enlazar(id: number, ordinal: number) {
  await sql`INSERT INTO expedientes_legacy.tbe2eenlaces
    (idexpediente, idusuarioalta, fechaalta, fechabaja, ordinale2e)
    VALUES (${id}, 1, '2026-12-01 09:00:00', NULL, ${ordinal})`.execute(bd.db);
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = ${ordinal}
    WHERE idexpediente = ${id}`.execute(bd.db);
}

async function cola() {
  return (
    await sql<{ idexpediente: number; ordinale2e: number; estado: string; tipoorigen: string }>`
      SELECT idexpediente, ordinale2e, estado, tipoorigen
      FROM expedientes_legacy.tbe2ecola ORDER BY idcola`.execute(bd.db)
  ).rows;
}

const filasDe = async () => (await cola()).map((f) => f.idexpediente);
const ficheros = () => readdirSync(carpeta).sort();

beforeAll(async () => {
  bd = await crearBd();
  await sembrarUsuarios(bd.db);
  await sql`CREATE SCHEMA lanzadera_legacy`.execute(bd.db);
  await sql`CREATE TABLE lanzadera_legacy.tbusuariosaplicaciones (
      id integer PRIMARY KEY, correousuario varchar(255), nombre varchar(255))`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbsuministradores
    (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
    VALUES (${EMPRESA}, 'Empresa Sintética Uno', 'B99970001', 'ESU', 'No'),
      (${EMPRESA_2}, 'Empresa Sintética Dos', 'B99970002', 'ESD', 'No')`.execute(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  for (const t of ["tbe2eenlaces", "tbe2ecola", "tbultimocambio"]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)}`.execute(bd.db);
  }
  await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores
    WHERE idexpediente = ANY(${IDS}::int[])`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${IDS}::int[])`.execute(
    bd.db,
  );
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL`.execute(bd.db);
  await crear(RAIZ, null);
  await crear(HIJO, RAIZ);
  await crear(LIBRE, null);
  await crear(AM_A, null, F_AM);
  await crear(BAS_1, AM_A, F_BASADO);
  await crear(BAS_2, AM_A, F_BASADO);
  await crear(LOTE_A, AM_A, F_LOTE);
  await crear(AM_B, null, F_AM);
  await crear(IND, null, F_IND);
  await sql`SELECT setval(${SECUENCIA}, 100, true)`.execute(bd.db);
  carpeta = mkdtempSync(join(tmpdir(), "e2e-aviso-escrituras-"));
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => INSTANTE,
    carpetaEntradaE2E: carpeta,
  });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
  rmSync(carpeta, { recursive: true, force: true });
});

const colocar = (exp: number, idpadre: number | null = null) =>
  app.inject({
    method: "POST",
    url: `/api/expedientes/${exp}/suministradores`,
    headers: cookie,
    payload: { idsuministrador: EMPRESA, idpadre },
  });
const mover = (exp: number, rel: number, idpadre: number | null) =>
  app.inject({
    method: "PATCH",
    url: `/api/expedientes/${exp}/suministradores/${rel}`,
    headers: cookie,
    payload: { idpadre },
  });
const quitar = (exp: number, rel: number) =>
  app.inject({
    method: "DELETE",
    url: `/api/expedientes/${exp}/suministradores/${rel}`,
    headers: cookie,
  });
const cambiarTipo = (id: number, payload: object) =>
  app.inject({
    method: "POST",
    url: `/api/expedientes/${id}/cambiar-tipo`,
    headers: cookie,
    payload,
  });

describe("Suministradores avisan a E2E tras confirmar (ExpedienteSuministradorServicio.cls:77, :136, :270)", () => {
  beforeEach(async () => {
    await enlazar(RAIZ, 1);
    await enlazar(HIJO, 2);
  });

  it("colocar, mover y quitar en una familia enlazada exportan una vez cada uno (fila y fichero)", async () => {
    const puesto = await colocar(HIJO);
    expect(puesto.statusCode, puesto.body).toBe(201);
    expect(await filasDe()).toEqual([RAIZ]);
    expect(ficheros()).toHaveLength(1);
    const primero = readFileSync(join(carpeta, ficheros()[0] as string), "utf8");
    expect(primero).toContain("Empresa Sintética Uno");
    expect(primero).toContain('"user": "persona.prueba06"');

    // Dos empresas: la segunda cuelga de la primera y después se mueve a la raíz y se quita.
    const { rows: puestas } = await sql<{ id: number }>`SELECT idexpedientesuministrador AS id
      FROM expedientes_legacy.tbexpedientessuministradores WHERE idexpediente = ${HIJO}`.execute(
      bd.db,
    );
    const rel = puestas[0]?.id as number;
    const segunda = await sql<{
      id: number;
    }>`INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista, descripcon)
      SELECT ${HIJO}, ${EMPRESA_2}, ${rel}, 'No', 'Sí', 'Subcontratista'
      RETURNING idexpedientesuministrador AS id`.execute(bd.db);
    const relSegunda = segunda.rows[0]?.id as number;

    const movida = await mover(HIJO, relSegunda, null);
    expect(movida.statusCode, movida.body).toBe(200);
    expect(await filasDe()).toEqual([RAIZ, RAIZ]);

    const quitada = await quitar(HIJO, relSegunda);
    expect(quitada.statusCode, quitada.body).toBe(200);
    expect(await cola()).toMatchObject([
      { idexpediente: RAIZ, ordinale2e: 101, estado: "Enviado", tipoorigen: "Auto" },
      { idexpediente: RAIZ, ordinale2e: 102 },
      { idexpediente: RAIZ, ordinale2e: 103 },
    ]);
    expect(ficheros()).toHaveLength(3);
  });

  it("una escritura rechazada o que no cambia el JSON no exporta", async () => {
    const puesto = await colocar(HIJO);
    expect(puesto.statusCode).toBe(201);
    const antes = { cola: await cola(), ficheros: ficheros() };

    expect((await colocar(HIJO)).statusCode).toBe(409); // ya colocada: se rechaza
    expect((await quitar(HIJO, 987654)).statusCode).toBe(404);

    expect(await cola()).toEqual(antes.cola);
    expect(ficheros()).toEqual(antes.ficheros);
  });

  it("en una familia sin enlazar no exporta nada", async () => {
    const res = await colocar(LIBRE);
    expect(res.statusCode, res.body).toBe(201);
    expect(await cola()).toEqual([]);
    expect(ficheros()).toEqual([]);
  });
});

describe("Cambiar Tipo avisa por familia (ExpedienteOperaciones.cls:2065-2074)", () => {
  beforeEach(async () => {
    await enlazar(AM_A, 1);
    await enlazar(BAS_1, 2);
    await enlazar(BAS_2, 3);
    await enlazar(LOTE_A, 4);
    await enlazar(AM_B, 5);
  });

  it("mover un basado a otro acuerdo marco exporta la familia nueva y la que deja, una vez cada una", async () => {
    const res = await cambiarTipo(BAS_1, { tipo: "basado", idpadre: AM_B });
    expect(res.statusCode, res.body).toBe(200);

    // Primero el expediente (familia nueva), después su padre anterior (familia que deja).
    expect(await filasDe()).toEqual([AM_B, AM_A]);
    expect(ficheros()).toEqual([
      `${AM_A}_102_20261214110000.json`,
      `${AM_B}_101_20261214110000.json`,
    ]);
    const nueva = readFileSync(join(carpeta, `${AM_B}_101_20261214110000.json`), "utf8");
    const antigua = readFileSync(join(carpeta, `${AM_A}_102_20261214110000.json`), "utf8");
    expect(nueva).toContain(`EXP/${BAS_1}`);
    expect(antigua).not.toContain(`EXP/${BAS_1}`);
  });

  it("si el padre anterior y el nuevo son de la misma familia, exporta una sola vez", async () => {
    const res = await cambiarTipo(BAS_1, { tipo: "basado", idpadre: LOTE_A });
    expect(res.statusCode, res.body).toBe(200);
    expect(await filasDe()).toEqual([AM_A]);
    expect(ficheros()).toHaveLength(1);
  });

  it("un expediente sin padre anterior avisa solo a su familia nueva", async () => {
    await enlazar(IND, 6);
    const res = await cambiarTipo(IND, { tipo: "basado", idpadre: AM_B });
    expect(res.statusCode, res.body).toBe(200);
    expect(await filasDe()).toEqual([AM_B]);
  });

  it("una conversión rechazada no exporta nada", async () => {
    const res = await cambiarTipo(AM_A, { tipo: "lote", idpadre: AM_B }); // AM_A tiene derivados
    expect(res.statusCode).toBe(409);
    expect(await cola()).toEqual([]);
    expect(ficheros()).toEqual([]);
  });

  it("una familia sin enlazar no exporta nada", async () => {
    await sql`DELETE FROM expedientes_legacy.tbe2eenlaces`.execute(bd.db);
    const res = await cambiarTipo(BAS_1, { tipo: "basado", idpadre: AM_B });
    expect(res.statusCode, res.body).toBe(200);
    expect(await cola()).toEqual([]);
  });
});
