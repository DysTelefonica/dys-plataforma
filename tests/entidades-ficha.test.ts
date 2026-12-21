import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import type { PuertoAvisoCambioE2E } from "../src/server/notificar-e2e.js";
import type { OpcionesEntidadesFicha } from "../src/shared/entidades-ficha.js";
import type { Ficha } from "../src/shared/ficha.js";
import {
  CONSULTA,
  limpiarEstado,
  MARTA,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let avisos: number[];
let fallaElAviso = false;

const CARLA = { id: 0, lanzadera: 0 };
const MARTA_ID = { id: 0, lanzadera: 0 };
const CONSULTA_ID = { id: 0 };

const EXP = 9611;
const OTRO = 9612;
const IDS = [EXP, OTRO] as const;

let idCom1 = 0;
let idCom2 = 0;
let idCpv1 = 0;
let idLugar1 = 0;
let idPecalA = 0;
let idPecalB = 0;
let idPecalNA = 0;
let idRac1 = 0;

const post = (url: string, cuerpo: unknown, headers: Record<string, string> = cookie) =>
  app.inject({ method: "POST", url, headers, payload: cuerpo as object });
const patch = (url: string, cuerpo: unknown, headers: Record<string, string> = cookie) =>
  app.inject({ method: "PATCH", url, headers, payload: cuerpo as object });
const del = (url: string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "DELETE", url, headers });
const get = (url: string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "GET", url, headers });

beforeAll(async () => {
  bd = await crearBd();
  await sembrarUsuarios(bd.db);
  const usuarios = await sql<{ id: number; email: string; lanzadera: number }>`
    SELECT id, email, id_lanzadera AS lanzadera FROM expedientes.usuarios
    WHERE email IN (${TRAMITADORA}, ${MARTA}, ${CONSULTA})`.execute(bd.db);
  for (const u of usuarios.rows) {
    if (u.email === TRAMITADORA) {
      CARLA.id = u.id;
      CARLA.lanzadera = u.lanzadera;
    } else if (u.email === MARTA) {
      MARTA_ID.id = u.id;
      MARTA_ID.lanzadera = u.lanzadera;
    } else if (u.email === CONSULTA) {
      CONSULTA_ID.id = u.id;
    }
  }

  // Catálogos sintéticos para las pruebas
  const coms = await sql<{ id: number }>`
    INSERT INTO expedientes_legacy.tbcomerciales (comercial)
    VALUES ('Comercial Alfa'), ('Comercial Beta')
    RETURNING idcomercial AS id`.execute(bd.db);
  idCom1 = coms.rows[0]?.id as number;
  idCom2 = coms.rows[1]?.id as number;

  const cpvs = await sql<{ id: number }>`
    INSERT INTO expedientes_legacy.tbcpv (cpv)
    VALUES ('72000000-5 Servicios TI')
    RETURNING idcpv AS id`.execute(bd.db);
  idCpv1 = cpvs.rows[0]?.id as number;

  const lugares = await sql<{ id: number }>`
    INSERT INTO expedientes_legacy.tblugaresejecucion (lugarejecucion)
    VALUES ('Base Naval')
    RETURNING idlugarejecucion AS id`.execute(bd.db);
  idLugar1 = lugares.rows[0]?.id as number;

  const pecales = await sql<{ id: number; pecal: string }>`
    INSERT INTO expedientes_legacy.tbpecal (pecal)
    VALUES ('PECAL 2210'), ('PECAL 2110'), ('N/A')
    RETURNING idpecal AS id, pecal`.execute(bd.db);
  idPecalB = pecales.rows.find((r) => r.pecal === "PECAL 2210")?.id as number;
  idPecalA = pecales.rows.find((r) => r.pecal === "PECAL 2110")?.id as number;
  idPecalNA = pecales.rows.find((r) => r.pecal === "N/A")?.id as number;

  const racs = await sql<{ id: number }>`
    INSERT INTO expedientes_legacy.tbracs (rac, correo)
    VALUES ('RAC Norte', 'rac.norte@ejemplo.invalid')
    RETURNING idrac AS id`.execute(bd.db);
  idRac1 = racs.rows[0]?.id as number;
});

afterAll(async () => {
  await bd.cerrar();
});

async function sembrarExpedientes() {
  for (const t of [
    "tbexpedientescomerciales",
    "tbexpedientescpvs",
    "tbexpedienteslugaresejecucion",
    "tbexpedientespecal",
    "tbexpedientesracs",
    "tbexpedientesresponsables",
    "tbexpedientesanualidades",
  ]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)} WHERE idexpediente = ANY(${[...IDS]}::int[])`.execute(
      bd.db,
    );
  }
  await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${[...IDS]}::int[])`.execute(
    bd.db,
  );
  for (const [id, titulo] of [
    [EXP, "Con entidades"],
    [OTRO, "Otro expediente"],
  ] as const) {
    await sql`INSERT INTO expedientes_legacy.tbexpedientes
      (idexpediente, titulo, codexp, fechacreacion, idusuariocreacion, cadenapecal, pecal)
      VALUES (${id}, ${titulo}, ${`ENT/${id}`}, '2025-01-01 08:00:00', '1', NULL, 'No')`.execute(
      bd.db,
    );
  }
}

beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sembrarExpedientes();
  await sembrarUsuarios(bd.db);
  avisos = [];
  fallaElAviso = false;
  const aviso: PuertoAvisoCambioE2E = {
    async avisar(solicitud) {
      avisos.push(solicitud.expediente);
      if (fallaElAviso) throw new Error("E2E no responde");
    },
  };
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-16T12:00:00Z"),
    avisoCambioE2E: aviso,
  });
  cookie = await sesionDe(app, TRAMITADORA);
});

afterEach(async () => {
  await app.close();
});

const ultimoCambio = async () =>
  (
    await sql<{ idexpediente: number; fechacambio: string; idusuariocambio: number }>`
      SELECT idexpediente, to_char(fechacambio, 'YYYY-MM-DD"T"HH24:MI:SS') AS fechacambio,
             idusuariocambio
      FROM expedientes_legacy.tbultimocambio ORDER BY id`.execute(bd.db)
  ).rows;

const cabeceraPecal = async (id = EXP) =>
  (
    await sql<{ cadenapecal: string | null; pecal: string | null }>`
      SELECT cadenapecal, pecal FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ${id}`.execute(bd.db)
  ).rows[0];

describe("GET /api/expedientes/:id/entidades/opciones", () => {
  it("devuelve los 6 catálogos ordenados a una tramitadora y rechaza a técnicos o sin sesión", async () => {
    expect(
      (await app.inject({ method: "GET", url: `/api/expedientes/${EXP}/entidades/opciones` }))
        .statusCode,
    ).toBe(401);

    const tecnico = await sesionDe(app, CONSULTA);
    expect((await get(`/api/expedientes/${EXP}/entidades/opciones`, tecnico)).statusCode).toBe(403);
    expect((await get("/api/expedientes/999999/entidades/opciones")).statusCode).toBe(404);

    const res = await get(`/api/expedientes/${EXP}/entidades/opciones`);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json<OpcionesEntidadesFicha>();
    expect(body.comerciales.map((c) => c.nombre)).toContain("Comercial Alfa");
    expect(body.cpvs.map((c) => c.nombre)).toContain("72000000-5 Servicios TI");
    expect(body.lugares.map((l) => l.nombre)).toContain("Base Naval");
    expect(body.pecal.map((p) => p.nombre)).toEqual(["N/A", "PECAL 2110", "PECAL 2210"]);
    expect(body.racs[0]).toMatchObject({ nombre: "RAC Norte", correo: "rac.norte@ejemplo.invalid" });
    expect(body.usuarios.length).toBeGreaterThan(0);
  });
});

describe("Comerciales", () => {
  it("alta idempotente, rechazo de catálogo desconocido y baja con último cambio y E2E", async () => {
    const malo = await post(`/api/expedientes/${EXP}/comerciales`, { idComercial: 999999 });
    expect(malo.statusCode).toBe(409);
    expect(malo.json().error).toBe("No aparece ese comercial en el repositorio");
    expect(avisos).toEqual([]);

    const alta = await post(`/api/expedientes/${EXP}/comerciales`, { idComercial: idCom1 });
    expect(alta.statusCode, alta.body).toBe(204);
    expect(avisos).toEqual([EXP]);
    expect(await ultimoCambio()).toEqual([
      { idexpediente: EXP, fechacambio: "2026-12-16T13:00:00", idusuariocambio: CARLA.lanzadera },
    ]);

    // Duplicado: no-op silencioso
    avisos = [];
    const dup = await post(`/api/expedientes/${EXP}/comerciales`, { idComercial: idCom1 });
    expect(dup.statusCode).toBe(204);
    expect(avisos).toEqual([]);

    const f = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    expect(f.entidades.comerciales).toEqual(["Comercial Alfa"]);
    expect(f.entidades.detalle.comerciales).toHaveLength(1);
    const idRel = f.entidades.detalle.comerciales[0]?.id as number;

    const baja = await del(`/api/expedientes/${EXP}/comerciales/${idRel}`);
    expect(baja.statusCode).toBe(204);
    expect(avisos).toEqual([EXP]);
    const fDespues = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    expect(fDespues.entidades.comerciales).toEqual([]);
  });
});

describe("CPV", () => {
  it("alta idempotente, rechazo de catálogo y baja con último cambio pero sin aviso a E2E", async () => {
    const malo = await post(`/api/expedientes/${EXP}/cpvs`, { idCpv: 999999 });
    expect(malo.statusCode).toBe(409);
    expect(malo.json().error).toBe("Se ha elegido un CPV no registrado previamente");

    expect((await post(`/api/expedientes/${EXP}/cpvs`, { idCpv: idCpv1 })).statusCode).toBe(204);
    expect(avisos).toEqual([]);
    expect(await ultimoCambio()).toHaveLength(1);

    // Duplicado = no-op
    expect((await post(`/api/expedientes/${EXP}/cpvs`, { idCpv: idCpv1 })).statusCode).toBe(204);

    const f = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    expect(f.entidades.cpvs).toEqual(["72000000-5 Servicios TI"]);
    const idRel = f.entidades.detalle.cpvs[0]?.id as number;

    expect((await del(`/api/expedientes/${EXP}/cpvs/${idRel}`)).statusCode).toBe(204);
    expect(avisos).toEqual([]);
    expect((await get(`/api/expedientes/${EXP}`)).json<Ficha>().entidades.cpvs).toEqual([]);
  });
});

describe("Lugares de ejecución", () => {
  it("alta idempotente, rechazo de catálogo y baja con último cambio y E2E", async () => {
    const malo = await post(`/api/expedientes/${EXP}/lugares`, { idLugar: 999999 });
    expect(malo.statusCode).toBe(409);
    expect(malo.json().error).toBe(
      "Se ha elegido un Lugar de Ejecución que parece no estar registrado previamente",
    );

    expect((await post(`/api/expedientes/${EXP}/lugares`, { idLugar: idLugar1 })).statusCode).toBe(
      204,
    );
    expect(avisos).toEqual([EXP]);
    expect(await ultimoCambio()).toHaveLength(1);

    avisos = [];
    expect((await post(`/api/expedientes/${EXP}/lugares`, { idLugar: idLugar1 })).statusCode).toBe(
      204,
    );
    expect(avisos).toEqual([]);

    const f = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    const idRel = f.entidades.detalle.lugares[0]?.id as number;
    expect((await del(`/api/expedientes/${EXP}/lugares/${idRel}`)).statusCode).toBe(204);
    expect(avisos).toEqual([EXP]);
  });
});

describe("PECAL y sincronización de cabecera", () => {
  it("actualiza cadenapecal y pecal en tbexpedientes, trata N/A como NULL/'No' y ordena con '|'", async () => {
    const malo = await post(`/api/expedientes/${EXP}/pecal`, { idPecal: 999999 });
    expect(malo.statusCode).toBe(409);
    expect(malo.json().error).toBe(
      "Se ha elegido una PECAL que parece no estar registrada previamente",
    );

    // Solo 'N/A' -> cadenapecal NULL, pecal 'No'
    expect((await post(`/api/expedientes/${EXP}/pecal`, { idPecal: idPecalNA })).statusCode).toBe(
      204,
    );
    expect(await cabeceraPecal()).toEqual({ cadenapecal: null, pecal: "No" });
    expect(avisos).toEqual([EXP]);

    // Quitar 'N/A' y añadir 2210 luego 2110 -> ordenado 'PECAL 2110|PECAL 2210', pecal 'Sí'
    const fNa = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    await del(`/api/expedientes/${EXP}/pecal/${fNa.entidades.detalle.pecal[0]?.id}`);
    expect((await post(`/api/expedientes/${EXP}/pecal`, { idPecal: idPecalB })).statusCode).toBe(
      204,
    );
    expect(await cabeceraPecal()).toEqual({ cadenapecal: "PECAL 2210", pecal: "Sí" });

    expect((await post(`/api/expedientes/${EXP}/pecal`, { idPecal: idPecalA })).statusCode).toBe(
      204,
    );
    expect(await cabeceraPecal()).toEqual({
      cadenapecal: "PECAL 2110|PECAL 2210",
      pecal: "Sí",
    });

    // Duplicado = no-op
    avisos = [];
    expect((await post(`/api/expedientes/${EXP}/pecal`, { idPecal: idPecalA })).statusCode).toBe(
      204,
    );
    expect(avisos).toEqual([]);

    // Quitar ambas -> NULL / 'No'
    const f = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    for (const p of f.entidades.detalle.pecal) {
      expect((await del(`/api/expedientes/${EXP}/pecal/${p.id}`)).statusCode).toBe(204);
    }
    expect(await cabeceraPecal()).toEqual({ cadenapecal: null, pecal: "No" });
  });
});

describe("RAC", () => {
  it("alta idempotente, rechazo de catálogo y baja con último cambio y E2E", async () => {
    const malo = await post(`/api/expedientes/${EXP}/racs`, { idRac: 999999 });
    expect(malo.statusCode).toBe(409);
    expect(malo.json().error).toBe(
      "Se ha elegido un RAC que parece no estar registrado previamente",
    );

    expect((await post(`/api/expedientes/${EXP}/racs`, { idRac: idRac1 })).statusCode).toBe(204);
    expect(avisos).toEqual([EXP]);

    const f = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    const idRel = f.entidades.detalle.racs[0]?.id as number;
    expect((await del(`/api/expedientes/${EXP}/racs/${idRel}`)).statusCode).toBe(204);
    expect(avisos).toEqual([EXP, EXP]);
  });
});

describe("Responsables", () => {
  it("alta (permite 0 JPs y 0 avisos, rechaza duplicado), edición de flags y baja", async () => {
    const alta = await post(`/api/expedientes/${EXP}/responsables`, {
      idUsuario: CARLA.lanzadera,
      esPreventa: true,
      esJefeProyecto: false,
      correoSiempre: false,
    });
    expect(alta.statusCode, alta.body).toBe(204);
    expect(avisos).toEqual([EXP]);

    // Duplicado -> 409
    const dup = await post(`/api/expedientes/${EXP}/responsables`, {
      idUsuario: CARLA.lanzadera,
      esPreventa: false,
      esJefeProyecto: true,
      correoSiempre: true,
    });
    expect(dup.statusCode).toBe(409);

    const f = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    expect(f.entidades.detalle.responsables).toHaveLength(1);
    const resp = f.entidades.detalle.responsables[0];
    expect(resp).toMatchObject({
      usuarioId: CARLA.lanzadera,
      esPreventa: true,
      jefeProyecto: false,
      avisos: false,
    });

    // Verificar valores 'Sí'/'No' en BD
    const { rows } = await sql<{
      espreventa: string;
      esjefeproyecto: string;
      correosiempre: string;
    }>`
      SELECT espreventa, esjefeproyecto, correosiempre
      FROM expedientes_legacy.tbexpedientesresponsables
      WHERE idexpedienteresponsable = ${resp?.id}`.execute(bd.db);
    expect(rows[0]).toEqual({ espreventa: "Sí", esjefeproyecto: "No", correosiempre: "No" });

    // PATCH flags
    const ed = await patch(`/api/expedientes/${EXP}/responsables/${resp?.id}`, {
      esPreventa: false,
      esJefeProyecto: true,
      correoSiempre: true,
    });
    expect(ed.statusCode).toBe(204);
    expect(avisos).toEqual([EXP, EXP]);

    const f2 = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    expect(f2.entidades.detalle.responsables[0]).toMatchObject({
      esPreventa: false,
      jefeProyecto: true,
      avisos: true,
    });

    // PATCH 404 para otro expediente
    expect(
      (await patch(`/api/expedientes/${OTRO}/responsables/${resp?.id}`, { esPreventa: true }))
        .statusCode,
    ).toBe(404);

    // DELETE
    expect((await del(`/api/expedientes/${EXP}/responsables/${resp?.id}`)).statusCode).toBe(204);
    expect(
      (await get(`/api/expedientes/${EXP}`)).json<Ficha>().entidades.detalle.responsables,
    ).toEqual([]);
  });

  it("el legacy guarda el id de la Lanzadera: las opciones, el alta y la lectura lo usan, nunca el id web", async () => {
    expect(CARLA.id).not.toBe(CARLA.lanzadera);
    const opciones = (
      await get(`/api/expedientes/${EXP}/entidades/opciones`)
    ).json<OpcionesEntidadesFicha>();
    expect(opciones.usuarios.map((u) => u.id)).toContain(CARLA.lanzadera);
    expect(opciones.usuarios.map((u) => u.id)).not.toContain(CARLA.id);

    // El id web de una persona no es un responsable: se rechaza y no queda nada escrito.
    const web = await post(`/api/expedientes/${EXP}/responsables`, { idUsuario: CARLA.id });
    expect(web.statusCode).toBe(409);
    expect(web.json()).toEqual({ error: "El usuario indicado no existe." });

    const alta = await post(`/api/expedientes/${EXP}/responsables`, { idUsuario: CARLA.lanzadera });
    expect(alta.statusCode, alta.body).toBe(204);
    const dup = await post(`/api/expedientes/${EXP}/responsables`, { idUsuario: CARLA.lanzadera });
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toEqual({ error: "Ese usuario ya es responsable de este expediente." });

    // Una fila escrita por el Access (id de la Lanzadera) se muestra con el nombre de la persona.
    await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables (idexpediente, idusuario)
      VALUES (${EXP}, ${MARTA_ID.lanzadera})`.execute(bd.db);
    const { rows } = await sql<{ idusuario: number }>`
      SELECT idusuario FROM expedientes_legacy.tbexpedientesresponsables
      WHERE idexpediente = ${EXP} ORDER BY idexpedienteresponsable`.execute(bd.db);
    expect(rows.map((r) => r.idusuario)).toEqual([CARLA.lanzadera, MARTA_ID.lanzadera]);
    const nombres = await sql<{ email: string; nombre: string }>`
      SELECT email, nombre FROM expedientes.usuarios WHERE email IN (${TRAMITADORA}, ${MARTA})`.execute(
      bd.db,
    );
    const nombre = (email: string) => nombres.rows.find((n) => n.email === email)?.nombre;
    const lista = (await get(`/api/expedientes/${EXP}`)).json<Ficha>().entidades.detalle
      .responsables;
    expect(lista.map((r) => [r.usuarioId, r.nombre])).toEqual([
      [CARLA.lanzadera, nombre(TRAMITADORA)],
      [MARTA_ID.lanzadera, nombre(MARTA)],
    ]);
    await sql`DELETE FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );
  });
});

describe("Anualidades", () => {
  it("valida año e importes literales, hace upsert con iva=21/ipsi=8/igic=7 y borra por año", async () => {
    const sinAnio = await post(`/api/expedientes/${EXP}/anualidades`, { biiva: 100 });
    expect(sinAnio.statusCode).toBe(409);
    expect(sinAnio.json().error).toBe("Se ha de incluir el año");

    const sinImportes = await post(`/api/expedientes/${EXP}/anualidades`, { anio: 2026 });
    expect(sinImportes.statusCode).toBe(409);
    expect(sinImportes.json().error).toBe("Se ha de incluir alguno de los cuatro importes");

    // Alta con 0 permitido
    const alta = await post(`/api/expedientes/${EXP}/anualidades`, {
      anio: 2026,
      biiva: 1000,
      biipsi: 0,
    });
    expect(alta.statusCode, alta.body).toBe(204);
    expect(avisos).toEqual([EXP]);

    const { rows: r1 } = await sql<{
      año: number;
      biiva: number | null;
      biipsi: number | null;
      iva: number;
      ipsi: number;
      igic: number;
    }>`SELECT "año", biiva, biipsi, iva, ipsi, igic FROM expedientes_legacy.tbexpedientesanualidades
       WHERE idexpediente = ${EXP}`.execute(bd.db);
    expect(r1).toEqual([{ año: 2026, biiva: 1000, biipsi: 0, iva: 21, ipsi: 8, igic: 7 }]);

    // Upsert mismo año
    const upsert = await post(`/api/expedientes/${EXP}/anualidades`, {
      anio: 2026,
      biexenta: 2500.5,
    });
    expect(upsert.statusCode).toBe(204);
    const { rows: r2 } = await sql<{ biiva: number | null; biexenta: number | null }>`
      SELECT biiva, biexenta FROM expedientes_legacy.tbexpedientesanualidades
      WHERE idexpediente = ${EXP}`.execute(bd.db);
    expect(r2).toEqual([{ biiva: null, biexenta: 2500.5 }]);

    // Baja por año
    expect((await del(`/api/expedientes/${EXP}/anualidades/abc`)).statusCode).toBe(400);
    expect((await del(`/api/expedientes/${EXP}/anualidades/2026`)).statusCode).toBe(204);
    expect((await get(`/api/expedientes/${EXP}`)).json<Ficha>().entidades.anualidades).toEqual([]);
  });
});

describe("Permisos, suplantación y aviso E2E no fatal", () => {
  it("rechaza con 403 a técnicos y en «Ver como»; «Actuar como» exige confirmación y atribuye al sujeto", async () => {
    const tecnico = await sesionDe(app, CONSULTA);
    expect(
      (await post(`/api/expedientes/${EXP}/comerciales`, { idComercial: idCom1 }, tecnico))
        .statusCode,
    ).toBe(403);

    const marta = await sesionDe(app, MARTA);
    // Iniciar «Ver como» Carla
    const ver = await post(
      "/api/suplantacion",
      { sujetoId: CARLA.id, motivo: "Comprobar entidades", minutos: 30 },
      marta,
    );
    expect(ver.statusCode).toBe(201);
    expect(
      (await post(`/api/expedientes/${EXP}/comerciales`, { idComercial: idCom1 }, marta))
        .statusCode,
    ).toBe(403);

    // Escalar a «Actuar como»
    const actuar = await post(
      "/api/suplantacion/actuar",
      { motivo: "Añadir comercial en su nombre" },
      marta,
    );
    expect(actuar.statusCode).toBe(200);

    // Sin cabecera X-Confirmar-Actuar -> 428
    expect(
      (await post(`/api/expedientes/${EXP}/comerciales`, { idComercial: idCom1 }, marta))
        .statusCode,
    ).toBe(428);

    // Con cabecera X-Confirmar-Actuar: 1 -> 204 y último cambio atribuido a Carla (sujeto)
    const ok = await post(
      `/api/expedientes/${EXP}/comerciales`,
      { idComercial: idCom1 },
      { ...marta, "X-Confirmar-Actuar": "1" },
    );
    expect(ok.statusCode, ok.body).toBe(204);
    expect(await ultimoCambio()).toEqual([
      { idexpediente: EXP, fechacambio: "2026-12-16T13:00:00", idusuariocambio: CARLA.lanzadera },
    ]);
  });

  it("un fallo del aviso a E2E no deshace lo guardado", async () => {
    fallaElAviso = true;
    const res = await post(`/api/expedientes/${EXP}/comerciales`, { idComercial: idCom2 });
    expect(res.statusCode).toBe(204);
    const f = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    expect(f.entidades.comerciales).toEqual(["Comercial Beta"]);
  });
});

describe("Alta rápida desde la ficha: la fila nueva del catálogo y su enlace al expediente", () => {
  // Cada «+» de Entidades da de alta en el catálogo (`POST /api/entidades/:clave`) y enlaza la fila a continuación con
  // el endpoint de siempre (`ComandoAlta<X>_Click`, `Form_FormExpedienteEntidades.cls:1318-1990`): los efectos del enlace
  // (último cambio, aviso a E2E, cabecera PECAL) han de ser los de enlazar una fila que ya existía.
  const familias = [
    { clave: "comerciales", bloque: "comerciales", campo: "idComercial", avisa: true },
    { clave: "cpv", bloque: "cpvs", campo: "idCpv", avisa: false },
    { clave: "lugares", bloque: "lugares", campo: "idLugar", avisa: true },
    { clave: "pecal", bloque: "pecal", campo: "idPecal", avisa: true },
    { clave: "racs", bloque: "racs", campo: "idRac", avisa: true },
  ] as const;
  const existente = () => ({
    comerciales: idCom1,
    cpv: idCpv1,
    lugares: idLugar1,
    pecal: idPecalA,
    racs: idRac1,
  });
  const contar = async (clave: string) =>
    (await get(`/api/entidades/${clave}`)).json<{ filas: unknown[] }>().filas.length;
  const enlazadas = async (bloque: (typeof familias)[number]["bloque"]) =>
    (await get(`/api/expedientes/${EXP}`)).json<Ficha>().entidades.detalle[bloque];

  for (const { clave, bloque, campo, avisa } of familias) {
    it(`${clave}: el alta en el catálogo no toca el expediente y el enlace deja lo mismo que enlazar una fila existente`, async () => {
      const nombre = `Alta rápida ${clave}`;
      const antes = await contar(clave);
      const alta = await post(`/api/entidades/${clave}`, { nombre });
      expect(alta.statusCode, alta.body).toBe(201);
      const { id } = alta.json<{ id: number }>();
      expect(await contar(clave)).toBe(antes + 1);

      // Solo el catálogo: ni vínculo, ni último cambio, ni aviso a E2E.
      expect(await enlazadas(bloque)).toEqual([]);
      expect(await ultimoCambio()).toEqual([]);
      expect(avisos).toEqual([]);
      // La opción nueva ya sale en el desplegable de la pestaña.
      const opciones = (await get(`/api/expedientes/${EXP}/entidades/opciones`)).json<
        Record<string, { id: number }[]>
      >();
      expect(opciones[bloque]?.some((o) => o.id === id)).toBe(true);

      const enlace = await post(`/api/expedientes/${EXP}/${bloque}`, { [campo]: id });
      expect(enlace.statusCode, enlace.body).toBe(204);
      const efectos = { avisos: [...avisos], cambios: await ultimoCambio() };
      expect(efectos.avisos).toEqual(avisa ? [EXP] : []);
      expect(efectos.cambios).toEqual([
        { idexpediente: EXP, fechacambio: "2026-12-16T13:00:00", idusuariocambio: CARLA.lanzadera },
      ]);
      const unida = await enlazadas(bloque);
      expect(unida.map((r) => r.nombre)).toEqual([nombre]);
      if (clave === "pecal") {
        expect(await cabeceraPecal()).toEqual({ cadenapecal: nombre, pecal: "Sí" });
      }

      // Control: enlazar una fila que ya existía deja exactamente los mismos efectos.
      expect((await del(`/api/expedientes/${EXP}/${bloque}/${unida[0]?.id}`)).statusCode).toBe(204);
      avisos = [];
      await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
      const normal = await post(`/api/expedientes/${EXP}/${bloque}`, {
        [campo]: existente()[clave],
      });
      expect(normal.statusCode, normal.body).toBe(204);
      expect({ avisos, cambios: await ultimoCambio() }).toEqual(efectos);
    });
  }

  it("el nombre repetido (con otras mayúsculas) o vacío se rechaza con el mensaje del legacy y no escribe nada", async () => {
    const antes = await contar("comerciales");
    const repetido = await post("/api/entidades/comerciales", { nombre: "comercial ALFA" });
    expect(repetido.statusCode).toBe(409);
    expect(repetido.json().error).toBe("Ese nombre de comercial ya está registrado");
    const vacio = await post("/api/entidades/comerciales", { nombre: "   " });
    expect(vacio.statusCode).toBe(409);
    expect(vacio.json().error).toBe("Falta el campo Comercial");
    expect(await contar("comerciales")).toBe(antes);
    expect(await enlazadas("comerciales")).toEqual([]);
    expect(await ultimoCambio()).toEqual([]);
    expect(avisos).toEqual([]);
  });

  it("un técnico no puede dar de alta en el catálogo y nada se escribe", async () => {
    const antes = await contar("racs");
    const tecnico = await sesionDe(app, CONSULTA);
    const res = await post("/api/entidades/racs", { nombre: "Alta del técnico" }, tecnico);
    expect(res.statusCode).toBe(403);
    expect(await contar("racs")).toBe(antes);
  });
});
