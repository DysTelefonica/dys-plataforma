import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import type { PuertoAvisoCambioE2E } from "../src/server/notificar-e2e.js";
import type { OpcionesEntidadesFicha } from "../src/shared/entidades-ficha.js";
import type { Ficha } from "../src/shared/ficha.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import {
  ADMIN1,
  ADMIN2,
  CONSULTA,
  limpiarEstado,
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

const TRAMITADORA1_ID = { id: 0, lanzadera: 0 };
const ADMIN1_ID = { id: 0, lanzadera: 0 };
const CONSULTA_ID = { id: 0 };
const ADMIN2_ID = { lanzadera: 0 };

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
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  const usuarios = await sql<{ id: number; email: string; lanzadera: number }>`
    SELECT id, email, id_lanzadera AS lanzadera FROM expedientes.usuarios
    WHERE email IN (${TRAMITADORA}, ${ADMIN1}, ${CONSULTA}, ${ADMIN2})`.execute(bd.db);
  for (const u of usuarios.rows) {
    if (u.email === TRAMITADORA) {
      TRAMITADORA1_ID.id = u.id;
      TRAMITADORA1_ID.lanzadera = u.lanzadera;
    } else if (u.email === ADMIN1) {
      ADMIN1_ID.id = u.id;
      ADMIN1_ID.lanzadera = u.lanzadera;
    } else if (u.email === CONSULTA) {
      CONSULTA_ID.id = u.id;
    } else if (u.email === ADMIN2) {
      ADMIN2_ID.lanzadera = u.lanzadera;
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
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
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
    expect(body.racs[0]).toMatchObject({
      nombre: "RAC Norte",
      correo: "rac.norte@ejemplo.invalid",
    });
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
      {
        idexpediente: EXP,
        fechacambio: "2026-12-16T13:00:00",
        idusuariocambio: TRAMITADORA1_ID.lanzadera,
      },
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
      idUsuario: TRAMITADORA1_ID.lanzadera,
      esPreventa: true,
      esJefeProyecto: false,
      correoSiempre: false,
    });
    expect(alta.statusCode, alta.body).toBe(204);
    expect(avisos).toEqual([EXP]);

    // Duplicado -> 409
    const dup = await post(`/api/expedientes/${EXP}/responsables`, {
      idUsuario: TRAMITADORA1_ID.lanzadera,
      esPreventa: false,
      esJefeProyecto: true,
      correoSiempre: true,
    });
    expect(dup.statusCode).toBe(409);

    const f = (await get(`/api/expedientes/${EXP}`)).json<Ficha>();
    expect(f.entidades.detalle.responsables).toHaveLength(1);
    const resp = f.entidades.detalle.responsables[0];
    expect(resp).toMatchObject({
      usuarioId: TRAMITADORA1_ID.lanzadera,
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
    expect(TRAMITADORA1_ID.id).not.toBe(TRAMITADORA1_ID.lanzadera);
    const opciones = (
      await get(`/api/expedientes/${EXP}/entidades/opciones`)
    ).json<OpcionesEntidadesFicha>();
    expect(opciones.usuarios.map((u) => u.id)).toContain(TRAMITADORA1_ID.lanzadera);
    expect(opciones.usuarios.map((u) => u.id)).not.toContain(TRAMITADORA1_ID.id);

    // El id web de una persona no es un responsable: se rechaza y no queda nada escrito.
    const web = await post(`/api/expedientes/${EXP}/responsables`, {
      idUsuario: TRAMITADORA1_ID.id,
    });
    expect(web.statusCode).toBe(409);
    expect(web.json()).toEqual({ error: "El usuario indicado no existe." });

    const alta = await post(`/api/expedientes/${EXP}/responsables`, {
      idUsuario: TRAMITADORA1_ID.lanzadera,
    });
    expect(alta.statusCode, alta.body).toBe(204);
    const dup = await post(`/api/expedientes/${EXP}/responsables`, {
      idUsuario: TRAMITADORA1_ID.lanzadera,
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toEqual({ error: "Ese usuario ya es responsable de este expediente." });

    // Una fila escrita por el Access (id de la Lanzadera) se muestra con el nombre de la persona.
    await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables (idexpediente, idusuario)
      VALUES (${EXP}, ${ADMIN1_ID.lanzadera})`.execute(bd.db);
    const { rows } = await sql<{ idusuario: number }>`
      SELECT idusuario FROM expedientes_legacy.tbexpedientesresponsables
      WHERE idexpediente = ${EXP} ORDER BY idexpedienteresponsable`.execute(bd.db);
    expect(rows.map((r) => r.idusuario)).toEqual([TRAMITADORA1_ID.lanzadera, ADMIN1_ID.lanzadera]);
    const nombres = await sql<{ email: string; nombre: string }>`
      SELECT email, nombre FROM expedientes.usuarios WHERE email IN (${TRAMITADORA}, ${ADMIN1})`.execute(
      bd.db,
    );
    const nombre = (email: string) => nombres.rows.find((n) => n.email === email)?.nombre;
    const lista = (await get(`/api/expedientes/${EXP}`)).json<Ficha>().entidades.detalle
      .responsables;
    expect(lista.map((r) => [r.usuarioId, r.nombre])).toEqual([
      [TRAMITADORA1_ID.lanzadera, nombre(TRAMITADORA)],
      [ADMIN1_ID.lanzadera, nombre(ADMIN1)],
    ]);
    await sql`DELETE FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );
  });
});

describe("Responsables: usuarios de la Lanzadera sin cuenta web (alta de técnico desde la ficha, EXP-104)", () => {
  const ALTA = 777001;
  const BAJA = 777002;

  beforeEach(async () => {
    await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
      (id, correousuario, nombre, usuariored, activado, fechabaja)
      VALUES (${ALTA}, 'uat.lanz.alta@telefonica.com', 'Lanzadera Alta Uat', 'lanz.alta', -1, NULL),
             (${BAJA}, 'uat.lanz.baja@telefonica.com', 'Lanzadera Baja Uat', 'lanz.baja', 0, '2026-01-01 00:00:00')`.execute(
      bd.db,
    );
  });
  afterEach(async () => {
    await sql`DELETE FROM expedientes_legacy.tbexpedientesresponsables
      WHERE idexpediente = ${EXP}`.execute(bd.db);
    await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones
      WHERE id IN (${ALTA}, ${BAJA})`.execute(bd.db);
  });

  it("el combo recoge a los activos de la Lanzadera (como getUsuariosTecnicos) sin repetir a los que ya tienen cuenta web y sin los de baja", async () => {
    const opciones = (
      await get(`/api/expedientes/${EXP}/entidades/opciones`)
    ).json<OpcionesEntidadesFicha>();
    expect(opciones.usuarios).toContainEqual({ id: ALTA, nombre: "Lanzadera Alta Uat" });
    expect(opciones.usuarios.map((u) => u.id)).not.toContain(BAJA);
    expect(opciones.usuarios.filter((u) => u.id === TRAMITADORA1_ID.lanzadera)).toHaveLength(1);
    const nombres = opciones.usuarios.map((u) => u.nombre.toLowerCase());
    expect(nombres).toEqual([...nombres].sort((a, b) => a.localeCompare(b, "es")));
  });

  it("se puede añadir como responsable y la ficha lo muestra con su nombre; el de baja se rechaza sin escribir", async () => {
    const baja = await post(`/api/expedientes/${EXP}/responsables`, { idUsuario: BAJA });
    expect(baja.statusCode).toBe(409);
    expect(baja.json()).toEqual({ error: "El usuario indicado no existe." });
    const alta = await post(`/api/expedientes/${EXP}/responsables`, { idUsuario: ALTA });
    expect(alta.statusCode, alta.body).toBe(204);
    const lista = (await get(`/api/expedientes/${EXP}`)).json<Ficha>().entidades.detalle
      .responsables;
    expect(lista.map((r) => [r.usuarioId, r.nombre])).toEqual([[ALTA, "Lanzadera Alta Uat"]]);
  });

  // Paridad con `getUsuariosTecnicos` (constructor.bas:278-318): TbUsuariosAplicaciones con FechaBaja Is Null, sin mirar
  // permisos, con el Nombre de la Lanzadera (Usuario.Nombre; Form_FormExpedienteEntidades.cls:1901-1913).
  it("si la persona con cuenta web existe en la Lanzadera manda la Lanzadera: su nombre en el combo y en la ficha, y de baja no se ofrece ni se acepta", async () => {
    await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
      (id, correousuario, nombre, activado, fechabaja)
      VALUES (${TRAMITADORA1_ID.lanzadera}, 'prueba.p0101@telefonica.com', 'Prueba 0101 En La Lanzadera', -1, NULL),
             (${ADMIN1_ID.lanzadera}, 'prueba.p0102@telefonica.com', 'Prueba 0102 De Baja', 0, '2026-01-01 00:00:00')`.execute(
      bd.db,
    );
    try {
      const opciones = (
        await get(`/api/expedientes/${EXP}/entidades/opciones`)
      ).json<OpcionesEntidadesFicha>();
      expect(opciones.usuarios.filter((u) => u.id === TRAMITADORA1_ID.lanzadera)).toEqual([
        { id: TRAMITADORA1_ID.lanzadera, nombre: "Prueba 0101 En La Lanzadera" },
      ]);
      expect(opciones.usuarios.map((u) => u.id)).not.toContain(ADMIN1_ID.lanzadera);
      const admin1 = await post(`/api/expedientes/${EXP}/responsables`, {
        idUsuario: ADMIN1_ID.lanzadera,
      });
      expect(admin1.statusCode).toBe(409);
      expect(admin1.json()).toEqual({ error: "El usuario indicado no existe." });
      const tramitadora1 = await post(`/api/expedientes/${EXP}/responsables`, {
        idUsuario: TRAMITADORA1_ID.lanzadera,
      });
      expect(tramitadora1.statusCode, tramitadora1.body).toBe(204);
      const lista = (await get(`/api/expedientes/${EXP}`)).json<Ficha>().entidades.detalle
        .responsables;
      expect(lista.map((r) => r.nombre)).toEqual(["Prueba 0101 En La Lanzadera"]);
    } finally {
      await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones
        WHERE id IN (${TRAMITADORA1_ID.lanzadera}, ${ADMIN1_ID.lanzadera})`.execute(bd.db);
    }
  });

  it("un activo de la Lanzadera sin ningún permiso de Expedientes también se ofrece (el Access no filtra por EsUsuarioTecnico)", async () => {
    await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
      (correousuario, idaplicacion, esusuariotecnico, esusuariosinacceso)
      VALUES ('uat.lanz.alta@telefonica.com', 19, 'No', 'Sí')`.execute(bd.db);
    const opciones = (
      await get(`/api/expedientes/${EXP}/entidades/opciones`)
    ).json<OpcionesEntidadesFicha>();
    expect(opciones.usuarios.map((u) => u.id)).toContain(ALTA);
    await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicacionespermisos
      WHERE correousuario = 'uat.lanz.alta@telefonica.com'`.execute(bd.db);
  });
});

describe("Responsables: paridad con el legacy (modResponsablesEdit, EliminarResponsable)", () => {
  type Fila = {
    idusuario: number;
    espreventa: string | null;
    esjefeproyecto: string | null;
    correosiempre: string | null;
  };
  const filas = async (id = EXP) =>
    (
      await sql<Fila & { id: number }>`
        SELECT idexpedienteresponsable AS id, idusuario, espreventa, esjefeproyecto, correosiempre
        FROM expedientes_legacy.tbexpedientesresponsables
        WHERE idexpediente = ${id} ORDER BY idexpedienteresponsable`.execute(bd.db)
    ).rows;
  // Todo lo que el legacy puede dejar escrito: filas de ambos expedientes, último cambio y avisos.
  const huella = async () => ({
    exp: await filas(EXP),
    otro: await filas(OTRO),
    ultimoCambio: await ultimoCambio(),
    avisos: [...avisos],
  });
  const sembrar = async (
    id: number,
    usuario: number,
    flags: [string | null, string | null, string | null],
  ) =>
    (
      await sql<{ id: number }>`
        INSERT INTO expedientes_legacy.tbexpedientesresponsables
          (idexpediente, idusuario, espreventa, esjefeproyecto, correosiempre)
        VALUES (${id}, ${usuario}, ${flags[0]}, ${flags[1]}, ${flags[2]})
        RETURNING idexpedienteresponsable AS id`.execute(bd.db)
    ).rows[0]?.id as number;
  const ruta = (id: number, rel?: number) =>
    `/api/expedientes/${id}/responsables${rel === undefined ? "" : `/${rel}`}`;
  const HOY = "2026-12-16T13:00:00";
  const cambioDeTramitadora = () => [
    { idexpediente: EXP, fechacambio: HOY, idusuariocambio: TRAMITADORA1_ID.lanzadera },
  ];

  describe("alta (ProcesarEdit create :260, InsertarResponsable)", () => {
    it("feliz: sin marcar nada guarda «No»/«No»/«No» (NormalizarBlancoANo), avisa a E2E y registra el último cambio", async () => {
      const res = await post(ruta(EXP), { idUsuario: ADMIN1_ID.lanzadera });
      expect(res.statusCode, res.body).toBe(204);
      expect(await filas()).toEqual([
        {
          id: expect.any(Number),
          idusuario: ADMIN1_ID.lanzadera,
          espreventa: "No",
          esjefeproyecto: "No",
          correosiempre: "No",
        },
      ]);
      expect(avisos).toEqual([EXP]);
      expect(await ultimoCambio()).toEqual(cambioDeTramitadora());
    });

    it("feliz: cada casilla marcada se guarda como «Sí» y las demás como «No»", async () => {
      const casos = [
        [{ esPreventa: true }, ["Sí", "No", "No"]],
        [{ esJefeProyecto: true }, ["No", "Sí", "No"]],
        [{ correoSiempre: true }, ["No", "No", "Sí"]],
        [{ esPreventa: true, esJefeProyecto: true, correoSiempre: true }, ["Sí", "Sí", "Sí"]],
      ] as const;
      for (const [cuerpo, [prev, jp, correo]] of casos) {
        await sembrarExpedientes();
        const res = await post(ruta(EXP), { idUsuario: ADMIN1_ID.lanzadera, ...cuerpo });
        expect(res.statusCode, res.body).toBe(204);
        expect(await filas()).toEqual([
          expect.objectContaining({ espreventa: prev, esjefeproyecto: jp, correosiempre: correo }),
        ]);
      }
    });

    it("límite: un expediente sin JP ni avisos es válido (UAT 2026-10-23) y admite a varias personas", async () => {
      expect((await post(ruta(EXP), { idUsuario: ADMIN1_ID.lanzadera })).statusCode).toBe(204);
      expect((await post(ruta(EXP), { idUsuario: ADMIN2_ID.lanzadera })).statusCode).toBe(204);
      expect((await filas()).map((f) => f.idusuario)).toEqual([
        ADMIN1_ID.lanzadera,
        ADMIN2_ID.lanzadera,
      ]);
    });

    it("triste: sin indicar el usuario responde 409 con el mensaje del legacy y no escribe nada", async () => {
      const antes = await huella();
      for (const cuerpo of [{}, { idUsuario: null }, { esPreventa: true }]) {
        const res = await post(ruta(EXP), cuerpo);
        expect(res.statusCode, res.body).toBe(409);
        expect(res.json()).toEqual({ error: "No se ha indicado el usuario del responsable" });
      }
      expect(await huella()).toEqual(antes);
    });

    it("triste: usuario no válido (0, negativo, texto) o con campos extra responde 400 y no escribe nada", async () => {
      const antes = await huella();
      for (const cuerpo of [
        { idUsuario: 0 },
        { idUsuario: -3 },
        { idUsuario: "x" },
        { idUsuario: ADMIN1_ID.lanzadera, esPreventa: "Sí" },
        { idUsuario: ADMIN1_ID.lanzadera, otro: true },
      ]) {
        expect((await post(ruta(EXP), cuerpo)).statusCode).toBe(400);
      }
      expect((await post(ruta(-4), { idUsuario: ADMIN1_ID.lanzadera })).statusCode).toBe(400);
      expect(await huella()).toEqual(antes);
    });

    it("triste: usuario que no existe y expediente que no existe se rechazan y no escriben nada", async () => {
      const antes = await huella();
      const sinUsuario = await post(ruta(EXP), { idUsuario: 2_000_000_001 });
      expect(sinUsuario.statusCode).toBe(409);
      expect(sinUsuario.json()).toEqual({ error: "El usuario indicado no existe." });
      const sinExpediente = await post(ruta(999_999), { idUsuario: ADMIN1_ID.lanzadera });
      expect(sinExpediente.statusCode).toBe(404);
      expect(sinExpediente.json()).toEqual({ error: "Expediente no encontrado." });
      expect(await huella()).toEqual(antes);
    });

    it("triste: repetir al responsable responde 409 y no cambia sus casillas, ni el último cambio, ni avisa", async () => {
      await sembrar(EXP, ADMIN1_ID.lanzadera, ["No", "Sí", "No"]);
      const antes = await huella();
      const res = await post(ruta(EXP), {
        idUsuario: ADMIN1_ID.lanzadera,
        esPreventa: true,
        esJefeProyecto: false,
        correoSiempre: true,
      });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: "Ese usuario ya es responsable de este expediente." });
      expect(await huella()).toEqual(antes);
    });

    it("límite: la misma persona puede ser responsable de otro expediente", async () => {
      await sembrar(OTRO, ADMIN1_ID.lanzadera, ["No", "No", "No"]);
      expect((await post(ruta(EXP), { idUsuario: ADMIN1_ID.lanzadera })).statusCode).toBe(204);
      expect(await filas(OTRO)).toHaveLength(1);
      expect(await filas(EXP)).toHaveLength(1);
    });
  });

  describe("edición (ProcesarEdit edit :331-336, GuardarResponsable :375-416)", () => {
    it("feliz: cada casilla cambia sola y conserva las otras dos", async () => {
      const casos = [
        [{ esPreventa: true }, ["Sí", "No", "Sí"]],
        [{ esJefeProyecto: true }, ["No", "Sí", "Sí"]],
        [{ correoSiempre: false }, ["No", "No", "No"]],
      ] as const;
      for (const [cuerpo, [prev, jp, correo]] of casos) {
        await sembrarExpedientes();
        avisos = [];
        const rel = await sembrar(EXP, ADMIN1_ID.lanzadera, ["No", "No", "Sí"]);
        const res = await patch(ruta(EXP, rel), cuerpo);
        expect(res.statusCode, res.body).toBe(204);
        expect(await filas()).toEqual([
          expect.objectContaining({
            id: rel,
            idusuario: ADMIN1_ID.lanzadera,
            espreventa: prev,
            esjefeproyecto: jp,
            correosiempre: correo,
          }),
        ]);
        expect(avisos).toEqual([EXP]);
        expect(await ultimoCambio()).toEqual(cambioDeTramitadora());
      }
    });

    it("feliz: las tres casillas a la vez, y solo cambia esa fila", async () => {
      const rel = await sembrar(EXP, ADMIN1_ID.lanzadera, ["No", "No", "No"]);
      const otra = await sembrar(EXP, ADMIN2_ID.lanzadera, ["Sí", "Sí", "Sí"]);
      const res = await patch(ruta(EXP, rel), {
        esPreventa: true,
        esJefeProyecto: true,
        correoSiempre: true,
      });
      expect(res.statusCode).toBe(204);
      expect(await filas()).toEqual([
        expect.objectContaining({
          id: rel,
          espreventa: "Sí",
          esjefeproyecto: "Sí",
          correosiempre: "Sí",
        }),
        expect.objectContaining({
          id: otra,
          espreventa: "Sí",
          esjefeproyecto: "Sí",
          correosiempre: "Sí",
        }),
      ]);
    });

    it("límite: guardar sin cambiar nada vuelve a escribir las mismas casillas y, como el legacy, registra el último cambio y avisa a E2E", async () => {
      const rel = await sembrar(EXP, ADMIN1_ID.lanzadera, ["No", "Sí", "No"]);
      const antes = await filas();
      const res = await patch(ruta(EXP, rel), {
        esPreventa: false,
        esJefeProyecto: true,
        correoSiempre: false,
      });
      expect(res.statusCode).toBe(204);
      expect(await filas()).toEqual(antes);
      expect(avisos).toEqual([EXP]);
      expect(await ultimoCambio()).toHaveLength(1);
    });

    it("límite: una casilla vacía o nula del Access se guarda como «No» al editar otra (NormalizarBlancoANo)", async () => {
      const rel = await sembrar(EXP, ADMIN1_ID.lanzadera, ["", null, "Sí"]);
      expect((await patch(ruta(EXP, rel), { correoSiempre: false })).statusCode).toBe(204);
      expect(await filas()).toEqual([
        expect.objectContaining({ espreventa: "No", esjefeproyecto: "No", correosiempre: "No" }),
      ]);
    });

    it("triste: el responsable no existe (o es de otro expediente) responde 404 y no escribe nada", async () => {
      const ajeno = await sembrar(OTRO, ADMIN1_ID.lanzadera, ["No", "No", "No"]);
      const antes = await huella();
      for (const rel of [ajeno, 2_000_000_001]) {
        const res = await patch(ruta(EXP, rel), { esPreventa: true });
        expect(res.statusCode).toBe(404);
        expect(res.json()).toEqual({ error: "Responsable no encontrado en este expediente." });
      }
      const sinExpediente = await patch(ruta(999_999, ajeno), { esPreventa: true });
      expect(sinExpediente.statusCode).toBe(404);
      expect(await huella()).toEqual(antes);
    });

    it("triste: cuerpo vacío, casilla que no es booleana o campo ajeno responde 400 y no escribe nada", async () => {
      const rel = await sembrar(EXP, ADMIN1_ID.lanzadera, ["No", "Sí", "No"]);
      const antes = await huella();
      for (const cuerpo of [{}, { esPreventa: "Sí" }, { esJefeProyecto: null }, { idUsuario: 1 }]) {
        expect((await patch(ruta(EXP, rel), cuerpo)).statusCode).toBe(400);
      }
      expect((await patch(ruta(EXP, -2), { esPreventa: true })).statusCode).toBe(400);
      expect(await huella()).toEqual(antes);
    });
  });

  describe("baja (EliminarResponsable :2597-2627, DELETE :2610)", () => {
    it("feliz: quita solo a ese responsable, registra el último cambio y avisa a E2E; el resto del expediente no cambia", async () => {
      const rel = await sembrar(EXP, ADMIN1_ID.lanzadera, ["Sí", "Sí", "Sí"]);
      await sembrar(EXP, ADMIN2_ID.lanzadera, ["No", "No", "No"]);
      await sembrar(OTRO, ADMIN1_ID.lanzadera, ["No", "No", "No"]);
      const res = await del(ruta(EXP, rel));
      expect(res.statusCode, res.body).toBe(204);
      expect((await filas()).map((f) => f.idusuario)).toEqual([ADMIN2_ID.lanzadera]);
      expect(await filas(OTRO)).toHaveLength(1);
      expect(avisos).toEqual([EXP]);
      expect(await ultimoCambio()).toEqual(cambioDeTramitadora());
    });

    it("límite: se puede quitar al último jefe de proyecto y al último responsable (la elección es libre desde la UAT 2026-10-23)", async () => {
      const jp = await sembrar(EXP, ADMIN1_ID.lanzadera, ["No", "Sí", "No"]);
      const otro = await sembrar(EXP, ADMIN2_ID.lanzadera, ["No", "No", "Sí"]);
      expect((await del(ruta(EXP, jp))).statusCode).toBe(204);
      expect((await filas()).filter((f) => f.esjefeproyecto === "Sí")).toEqual([]);
      expect((await del(ruta(EXP, otro))).statusCode).toBe(204);
      expect(await filas()).toEqual([]);
      expect(avisos).toEqual([EXP, EXP]);
    });

    it("límite: quitar uno que ya no está no falla y, como el legacy (el DELETE no comprueba filas), registra el último cambio y avisa", async () => {
      const ajeno = await sembrar(OTRO, ADMIN1_ID.lanzadera, ["No", "No", "No"]);
      for (const rel of [ajeno, 2_000_000_001]) {
        await limpiarAvisosYUltimoCambio();
        const res = await del(ruta(EXP, rel));
        expect(res.statusCode, res.body).toBe(204);
        expect(avisos).toEqual([EXP]);
        expect(await ultimoCambio()).toHaveLength(1);
      }
      expect(await filas(OTRO)).toHaveLength(1);
    });

    it("triste: expediente inexistente responde 404 y identificadores no válidos 400, sin escribir nada", async () => {
      const rel = await sembrar(EXP, ADMIN1_ID.lanzadera, ["No", "No", "No"]);
      const antes = await huella();
      expect((await del(ruta(999_999, rel))).statusCode).toBe(404);
      expect((await del(ruta(EXP, -1))).statusCode).toBe(400);
      expect((await del(`${ruta(EXP)}/abc`)).statusCode).toBe(400);
      expect(await huella()).toEqual(antes);
    });
  });

  describe("quién puede (EsAdministrador = Tramitador), «Ver como» y «Actuar como»", () => {
    it("sin sesión 401 y técnico 403 en las tres escrituras; nada queda escrito", async () => {
      const rel = await sembrar(EXP, ADMIN1_ID.lanzadera, ["No", "Sí", "No"]);
      const antes = await huella();
      const tecnico = await sesionDe(app, CONSULTA);
      const origen = { "sec-fetch-site": "same-origin" };
      for (const cabeceras of [origen, tecnico]) {
        const esperado = cabeceras === origen ? 401 : 403;
        expect(
          (await post(ruta(EXP), { idUsuario: ADMIN2_ID.lanzadera }, cabeceras)).statusCode,
        ).toBe(esperado);
        expect((await patch(ruta(EXP, rel), { esPreventa: true }, cabeceras)).statusCode).toBe(
          esperado,
        );
        expect((await del(ruta(EXP, rel), cabeceras)).statusCode).toBe(esperado);
      }
      expect(await huella()).toEqual(antes);
    });

    it("«Ver como» 403; «Actuar como» exige confirmación (428) y, confirmada, atribuye alta, edición y baja al sujeto", async () => {
      const rel = await sembrar(EXP, ADMIN2_ID.lanzadera, ["No", "No", "No"]);
      const admin1 = await sesionDe(app, ADMIN1);
      expect(
        (
          await post(
            "/api/suplantacion",
            { sujetoId: TRAMITADORA1_ID.id, motivo: "Comprobar responsables", minutos: 30 },
            admin1,
          )
        ).statusCode,
      ).toBe(201);
      const antes = await huella();
      const intentos = () => [
        post(ruta(EXP), { idUsuario: ADMIN1_ID.lanzadera }, admin1),
        patch(ruta(EXP, rel), { esPreventa: true }, admin1),
        del(ruta(EXP, rel), admin1),
      ];
      for (const r of await Promise.all(intentos())) expect(r.statusCode).toBe(403);
      expect(await huella()).toEqual(antes);

      expect(
        (
          await post(
            "/api/suplantacion/actuar",
            { motivo: "Cambiar responsables en su nombre" },
            admin1,
          )
        ).statusCode,
      ).toBe(200);
      for (const r of await Promise.all(intentos())) expect(r.statusCode).toBe(428);
      expect(await huella()).toEqual(antes);

      const confirmada = { ...admin1, "X-Confirmar-Actuar": "1" };
      expect(
        (await post(ruta(EXP), { idUsuario: ADMIN1_ID.lanzadera }, confirmada)).statusCode,
      ).toBe(204);
      expect((await patch(ruta(EXP, rel), { esPreventa: true }, confirmada)).statusCode).toBe(204);
      expect((await del(ruta(EXP, rel), confirmada)).statusCode).toBe(204);
      expect(avisos).toEqual([EXP, EXP, EXP]);
      expect(await ultimoCambio()).toEqual(cambioDeTramitadora());
    });
  });

  it("un fallo del aviso a E2E no deshace el alta, la edición ni la baja de un responsable", async () => {
    fallaElAviso = true;
    const alta = await post(ruta(EXP), { idUsuario: ADMIN1_ID.lanzadera, esJefeProyecto: true });
    expect(alta.statusCode).toBe(204);
    const [fila] = await filas();
    expect(fila).toMatchObject({ esjefeproyecto: "Sí" });
    expect((await patch(ruta(EXP, fila?.id as number), { esJefeProyecto: false })).statusCode).toBe(
      204,
    );
    expect(await filas()).toEqual([expect.objectContaining({ esjefeproyecto: "No" })]);
    expect((await del(ruta(EXP, fila?.id as number))).statusCode).toBe(204);
    expect(await filas()).toEqual([]);
    expect(avisos).toEqual([EXP, EXP, EXP]);
  });

  const limpiarAvisosYUltimoCambio = async () => {
    avisos = [];
    await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
  };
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

  // Form_FormExpedienteEntidades.cls:41-44: `If Not IsNumeric(m_Año)` → «Se ha de incluir el año»; el año se escribe
  // tal cual (ExpedienteOperaciones.cls:1305, `Año` es smallint), sin completarlo a cuatro cifras.
  const anualidades = async () =>
    (
      await sql<{ año: number; biiva: number | null }>`
        SELECT "año", biiva FROM expedientes_legacy.tbexpedientesanualidades
        WHERE idexpediente = ${EXP} ORDER BY idanualidad`.execute(bd.db)
    ).rows;

  it("acepta cualquier año numérico, también «26»: se guarda tal como se escribe, sin completar a cuatro cifras", async () => {
    const texto = await post(`/api/expedientes/${EXP}/anualidades`, { anio: "26", biiva: 100 });
    expect(texto.statusCode, texto.body).toBe(204);
    const numero = await post(`/api/expedientes/${EXP}/anualidades`, { anio: 7, biiva: 200 });
    expect(numero.statusCode, numero.body).toBe(204);
    const limite = await post(`/api/expedientes/${EXP}/anualidades`, {
      anio: " 32767 ",
      biiva: 300,
    });
    expect(limite.statusCode, limite.body).toBe(204);
    expect(await anualidades()).toEqual([
      { año: 26, biiva: 100 },
      { año: 7, biiva: 200 },
      { año: 32767, biiva: 300 },
    ]);
    // El mismo año escrito de otra forma sustituye la fila, no la duplica.
    expect(
      (await post(`/api/expedientes/${EXP}/anualidades`, { anio: "026", biiva: 150 })).statusCode,
    ).toBe(204);
    expect(await anualidades()).toEqual([
      { año: 26, biiva: 150 },
      { año: 7, biiva: 200 },
      { año: 32767, biiva: 300 },
    ]);
    // Se puede quitar por ese año.
    expect((await del(`/api/expedientes/${EXP}/anualidades/26`)).statusCode).toBe(204);
    expect((await anualidades()).map((a) => a.año)).toEqual([7, 32767]);
  });

  it.each([
    ["ausente", { biiva: 100 }],
    ["nulo", { anio: null, biiva: 100 }],
    ["vacío", { anio: "", biiva: 100 }],
    ["solo espacios", { anio: "   ", biiva: 100 }],
    ["texto", { anio: "abc", biiva: 100 }],
    ["cifras con letras", { anio: "20x6", biiva: 100 }],
    ["texto y sin importes (el año se comprueba antes)", { anio: "abc" }],
  ])("año %s: 409 «Se ha de incluir el año» y no escribe nada", async (_caso, cuerpo) => {
    const antes = JSON.stringify([await anualidades(), await ultimoCambio()]);
    const res = await post(`/api/expedientes/${EXP}/anualidades`, cuerpo);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json()).toEqual({ error: "Se ha de incluir el año" });
    expect(JSON.stringify([await anualidades(), await ultimoCambio()])).toBe(antes);
    expect(avisos).toEqual([]);
  });

  it.each([
    ["32768", "32768"],
    ["-32769", "-32769"],
  ])(
    "año %s: fuera del rango de la columna, 409 «El año indicado no es válido.» y no escribe nada",
    async (_caso, anio) => {
      const res = await post(`/api/expedientes/${EXP}/anualidades`, { anio, biiva: 100 });
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toEqual({ error: "El año indicado no es válido." });
      expect(await anualidades()).toEqual([]);
      expect(await ultimoCambio()).toEqual([]);
    },
  );

  it("los importes siguen igual: con año numérico y sin importes, 409 «Se ha de incluir alguno de los cuatro importes»", async () => {
    const res = await post(`/api/expedientes/${EXP}/anualidades`, { anio: "26" });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json()).toEqual({ error: "Se ha de incluir alguno de los cuatro importes" });
    expect(await anualidades()).toEqual([]);
  });
});

describe("Permisos, suplantación y aviso E2E no fatal", () => {
  it("rechaza con 403 a técnicos y en «Ver como»; «Actuar como» exige confirmación y atribuye al sujeto", async () => {
    const tecnico = await sesionDe(app, CONSULTA);
    expect(
      (await post(`/api/expedientes/${EXP}/comerciales`, { idComercial: idCom1 }, tecnico))
        .statusCode,
    ).toBe(403);

    const admin1 = await sesionDe(app, ADMIN1);
    // Iniciar «Ver como» Tramitadora 01
    const ver = await post(
      "/api/suplantacion",
      { sujetoId: TRAMITADORA1_ID.id, motivo: "Comprobar entidades", minutos: 30 },
      admin1,
    );
    expect(ver.statusCode).toBe(201);
    expect(
      (await post(`/api/expedientes/${EXP}/comerciales`, { idComercial: idCom1 }, admin1))
        .statusCode,
    ).toBe(403);

    // Escalar a «Actuar como»
    const actuar = await post(
      "/api/suplantacion/actuar",
      { motivo: "Añadir comercial en su nombre" },
      admin1,
    );
    expect(actuar.statusCode).toBe(200);

    // Sin cabecera X-Confirmar-Actuar -> 428
    expect(
      (await post(`/api/expedientes/${EXP}/comerciales`, { idComercial: idCom1 }, admin1))
        .statusCode,
    ).toBe(428);

    // Con cabecera X-Confirmar-Actuar: 1 -> 204 y último cambio atribuido a Tramitadora 01 (sujeto)
    const ok = await post(
      `/api/expedientes/${EXP}/comerciales`,
      { idComercial: idCom1 },
      { ...admin1, "X-Confirmar-Actuar": "1" },
    );
    expect(ok.statusCode, ok.body).toBe(204);
    expect(await ultimoCambio()).toEqual([
      {
        idexpediente: EXP,
        fechacambio: "2026-12-16T13:00:00",
        idusuariocambio: TRAMITADORA1_ID.lanzadera,
      },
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
        {
          idexpediente: EXP,
          fechacambio: "2026-12-16T13:00:00",
          idusuariocambio: TRAMITADORA1_ID.lanzadera,
        },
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
