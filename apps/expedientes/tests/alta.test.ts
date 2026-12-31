import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CLAVE_BLOQUEO_ALTA } from "../src/server/alta.js";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import type { PuertoAvisoCambioE2E } from "../src/server/notificar-e2e.js";
import { CUERPO_VACIO, MENSAJES_ALTA } from "../src/shared/alta.js";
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
 * Alta de expedientes (EXP-CAP-001): el resultado en la base es el del legacy
 * (Form_FormExpedienteAltaTipo.cls:110-185, ExpedienteOperaciones.Registrar con alta :28-625,
 * EstablecerDTODeExpediente :2120-2192, PersistirArbolDesdeMemoria y AsignarRolPorTipo
 * :330-448). Cada valor esperado está escrito a mano.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let avisos: number[];
const TRAMITADORA1_ID = { id: 0, lanzadera: 0 };
const ADMIN1_ID = { id: 0, lanzadera: 0 };

const AM = 9411;
const LOTE_1 = 9412;
const LOTE_2 = 9413;
const IND = 9414;
const AJENO = 9419;
// EXP-080: los AM de los ordinales y sus derivados (ver «sembrarOrdinales»).
const AM_ORD = 9421; // lotes 01, 02 y 03; un basado «07»; el lote 02 tiene basados «01», «03» y «x»
const LOTE_ORD_02 = 9423;
const BASADO_ORD_01 = 9426;
const BASADO_ORD_03 = 9427;
const AM_99 = 9431; // un solo lote, el 99
const AM_X = 9433; // un lote «x» y un basado «05»
const AM_VACIO = 9436; // sin derivados
const IDS_ORD = [
  9421, 9422, 9423, 9424, 9425, 9426, 9427, 9428, 9431, 9432, 9433, 9434, 9435, 9436,
];
const IDS = [AM, LOTE_1, LOTE_2, IND, AJENO, ...IDS_ORD];
const HIJAS = [
  "tbexpedientescomerciales",
  "tbexpedientescpvs",
  "tbexpedientespecal",
  "tbexpedientesracs",
  "tbexpedienteslugaresejecucion",
  "tbexpedientesresponsables",
  "tbexpedientessuministradores",
  "tbexpedienteshitos",
  "tbexpedientesmodificados",
  "tbexpedientesanualidades",
];

type Fila = Record<string, string | number | null>;
const q = (s: ReturnType<typeof sql>) => s.execute(bd.db);

async function crear(id: number, columnas: Fila): Promise<void> {
  const nombres = Object.keys(columnas);
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, ${sql.join(
    nombres.map((n) => sql.id(n)),
  )}) VALUES (${id}, ${sql.join(nombres.map((n) => columnas[n] ?? null))})`.execute(bd.db);
}

const banderas = (am: string, lote: string, basado: string, exp: string) => ({
  esam: am,
  eslote: lote,
  esbasado: basado,
  esexpediente: exp,
});

beforeAll(async () => {
  bd = await crearBd();
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  const usuarios = await sql<{ id: number; email: string; lanzadera: number }>`
    SELECT id, email, id_lanzadera AS lanzadera FROM expedientes.usuarios
    WHERE email IN (${TRAMITADORA}, ${ADMIN1})`.execute(bd.db);
  for (const u of usuarios.rows) {
    if (u.email === TRAMITADORA)
      Object.assign(TRAMITADORA1_ID, { id: u.id, lanzadera: u.lanzadera });
    else Object.assign(ADMIN1_ID, { id: u.id, lanzadera: u.lanzadera });
  }
  await q(sql`INSERT INTO expedientes_legacy.tbgradosclasificacion (idgradoclasificacion, gradoclasificacion)
    VALUES (9401, 'Grado A')`);
  await q(sql`INSERT INTO expedientes_legacy.tborganoscontratacion (idorganocontratacion, organocontratacion)
    VALUES (9401, 'Órgano X')`);
  await q(sql`INSERT INTO expedientes_legacy.tbejercitos (idejercito, ejercito)
    VALUES (9401, 'Tierra'), (9402, 'N/A')`);
  await q(sql`INSERT INTO expedientes_legacy.tboficinasprograma (idoficinaprograma, oficinaprograma)
    VALUES (9401, 'Oficina 1')`);
  await q(sql`INSERT INTO expedientes_legacy.tbpecal (idpecal, pecal)
    VALUES (9401, 'PECAL 1'), (9402, 'N/A')`);
  await q(sql`INSERT INTO expedientes_legacy.tbcomerciales (idcomercial, comercial)
    VALUES (9401, 'Comercial 1'), (9402, 'Comercial 2')`);
  await q(sql`INSERT INTO expedientes_legacy.tbcpv (idcpv, cpv) VALUES (9401, 'CPV 1')`);
  await q(sql`INSERT INTO expedientes_legacy.tbracs (idrac, rac) VALUES (9401, 'RAC 1')`);
  await q(sql`INSERT INTO expedientes_legacy.tblugaresejecucion (idlugarejecucion, lugarejecucion)
    VALUES (9401, 'Lugar 1')`);
  await q(sql`INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, consorciopropio)
    VALUES (9401, 'Propia', 'A00000001', 'Sí'), (9402, 'Ajena', 'B00000002', 'No'),
           (9403, 'Propia 2', 'A00000003', 'Sí')`);
});
afterAll(async () => {
  await bd.cerrar();
});

async function sembrar(): Promise<void> {
  await q(sql`DELETE FROM expedientes_legacy.tbultimocambio`);
  const nuevos = sql`(SELECT idexpediente FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${IDS}::int[]) OR idexpedientepadre = ANY(${IDS}::int[]))`;
  for (const t of HIJAS) {
    await q(
      sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)} WHERE idexpediente IN ${nuevos}`,
    );
  }
  await q(sql`DELETE FROM expedientes_legacy.tbexpedientes
    WHERE idexpedientepadre = ANY(${IDS}::int[]) AND idexpediente <> ALL(${IDS}::int[])`);
  await q(
    sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${IDS}::int[])`,
  );
  await q(sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente < 9000`);

  await crear(AM, {
    ...banderas("Sí", "No", "No", "No"),
    titulo: "Acuerdo marco",
    codexp: "AM/9411",
    codexplargo: "LARGO-AM",
    nemotecnico: "NEM-AM",
    npedido: "PED-AM",
    codproyecto: "PROY-AM",
    cods4h: "S4H-AM",
    objetocontrato: "Objeto AM",
    observaciones: "Obs AM",
    importelicitacion: 1000,
    importecontratacion: 900,
    ambito: "Defensa",
    aplicaestado: "Sí",
    agedysaplica: "Sí",
    agedysgenerico: "No",
    hpsaplica: "No",
    postagedo: "No",
    idgradoclasificacion: 9401,
    idorganocontratacion: 9401,
    idejercito: 9401,
    idoficinaprograma: 9401,
    accesosharepoint: "https://ejemplo.invalid/am",
    codigoactividad: "ACT-AM",
    aplicatareas4h: "No",
    contratistaprincipal: "No",
    fechaadjudicacion: "2026-03-01",
    fechainiciocontrato: "2026-04-01",
    fechafincontrato: "2027-06-30",
    garantiameses: "12",
    fechafingarantia: "2028-06-30",
    tipo: "Acuerdo Marco",
    estado: "Ejecución",
  });
  const lote = (ordinal: string, nemotecnico: string, titulo: string): Fila => ({
    ...banderas("No", "Sí", "No", "No"),
    idexpedientepadre: AM,
    titulo,
    ordinal,
    nemotecnico,
    aplicaestado: "Sí",
    agedysaplica: "No",
    ambito: "Defensa",
    tipo: "Lote",
  });
  await crear(LOTE_1, lote("01", "NEM-AM_L01", "Lote 1"));
  await crear(LOTE_2, lote("02", "NEM-AM_L02", "Lote 2"));
  await crear(IND, {
    ...banderas("No", "No", "No", "Sí"),
    titulo: "Individual",
    codexp: "IND/9414",
    aplicaestado: "Sí",
    agedysaplica: "No",
    ambito: "Defensa",
  });

  // Las colecciones del AM: filas sin catálogo (9499), un lugar repetido, banderas de responsables
  // sin normalizar y un árbol con las tres clases de nodo.
  await q(sql`INSERT INTO expedientes_legacy.tbexpedientescomerciales (idexpediente, idcomercial)
    VALUES (${AM}, 9402), (${AM}, 9401), (${AM}, 9499)`);
  await q(
    sql`INSERT INTO expedientes_legacy.tbexpedientescpvs (idexpediente, idcpv) VALUES (${AM}, 9401)`,
  );
  await q(
    sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal) VALUES (${AM}, 9401)`,
  );
  await q(
    sql`INSERT INTO expedientes_legacy.tbexpedientesracs (idexpediente, idrac)
      VALUES (${AM}, 9401), (${AM}, 9499)`,
  );
  await q(sql`INSERT INTO expedientes_legacy.tbexpedienteslugaresejecucion (idexpediente, idlugarejecucion)
    VALUES (${AM}, 9401), (${AM}, 9401), (${AM}, 9499)`);
  await q(sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables
      (idexpediente, idusuario, esjefeproyecto, correosiempre, espreventa)
    VALUES (${AM}, ${TRAMITADORA1_ID.lanzadera}, 'Sí', NULL, ' '), (${AM}, ${ADMIN1_ID.lanzadera}, '', 'Sí', 'No'),
           (${AM}, ${TRAMITADORA1_ID.lanzadera}, 'No', 'Sí', 'Sí')`);
  await q(sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
    VALUES (${AM}, 'Hito AM', '2026-05-01')`);
  await q(sql`INSERT INTO expedientes_legacy.tbexpedientesmodificados (idexpediente, nmodificado)
    VALUES (${AM}, '1')`);
  await q(sql`INSERT INTO expedientes_legacy.tbexpedientesanualidades (idexpediente, año)
    VALUES (${AM}, 2026)`);
  const raiz = await sql<{ id: number }>`INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista, descripcon)
    VALUES (${AM}, 9401, NULL, 'Sí', 'No', 'Adjudicatario')
    RETURNING idexpedientesuministrador AS id`.execute(bd.db);
  const idRaiz = (raiz.rows[0] as { id: number }).id;
  await q(sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista, descripcon)
    VALUES (${AM}, 9402, ${idRaiz}, 'Sí', NULL, 'Otra cosa'),
           (${AM}, 9403, NULL, 'No', 'Sí', 'Participación Telefónica')`);
}

/**
 * Fixture de EXP-080 (Nº de lote / Nº de basado): los hermanos con huecos, con un ordinal no numérico y
 * en el borde 99 → 100. `UltimoLoteDerivado` / `UltimoBasadoDerivado` leen el último por
 * `ORDER BY Ordinal DESC` (texto), por eso «x» gana a los numéricos.
 */
async function sembrarOrdinales(): Promise<void> {
  const am = (id: number, nemotecnico: string): Fila => ({
    ...banderas("Sí", "No", "No", "No"),
    titulo: `AM ${nemotecnico}`,
    codexp: `AM/${id}`,
    nemotecnico,
    ambito: "Defensa",
    aplicaestado: "Sí",
    agedysaplica: "No",
    tipo: "Acuerdo Marco",
  });
  const hijo = (
    padre: number,
    tipo: "lote" | "basado",
    ordinal: string,
    nemotecnico: string,
    codexp: string | null = null,
  ): Fila => ({
    ...(tipo === "lote" ? banderas("No", "Sí", "No", "No") : banderas("No", "No", "Sí", "No")),
    idexpedientepadre: padre,
    titulo: `${nemotecnico} (${ordinal})`,
    ordinal,
    nemotecnico,
    codexp,
    aplicaestado: "Sí",
    agedysaplica: "No",
    ambito: "Defensa",
    tipo: tipo === "lote" ? "Lote" : "Contrato Basado de AM",
  });
  await crear(AM_ORD, am(AM_ORD, "NEM-O"));
  await crear(9422, hijo(AM_ORD, "lote", "01", "NEM-O_L01"));
  await crear(LOTE_ORD_02, hijo(AM_ORD, "lote", "02", "NEM-O_L02"));
  await crear(9424, hijo(AM_ORD, "lote", "03", "NEM-O_L03"));
  await crear(9425, hijo(AM_ORD, "basado", "07", "NEM-O_CB07", "CB/O7"));
  await crear(BASADO_ORD_01, hijo(LOTE_ORD_02, "basado", "01", "NEM-O_L02_CB01-ant", "CB/O1"));
  await crear(BASADO_ORD_03, hijo(LOTE_ORD_02, "basado", "03", "NEM-O_L02_CB03", "CB/O3"));
  await crear(9428, hijo(LOTE_ORD_02, "basado", "x", "NEM-O_L02_CBx", "CB/Ox"));
  await crear(AM_99, am(AM_99, "NEM-99"));
  await crear(9432, hijo(AM_99, "lote", "99", "NEM-99_L99"));
  await crear(AM_X, am(AM_X, "NEM-X"));
  await crear(9434, hijo(AM_X, "lote", "x", "NEM-X_Lx"));
  await crear(9435, hijo(AM_X, "basado", "05", "NEM-X_CB05", "CB/X5"));
  await crear(AM_VACIO, am(AM_VACIO, "NEM-V"));
}

beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sembrar();
  await sembrarOrdinales();
  avisos = [];
  const aviso: PuertoAvisoCambioE2E = {
    async avisar({ expediente }) {
      avisos.push(expediente);
    },
  };
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-14T10:00:00Z"),
    avisoCambioE2E: aviso,
  });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

const alta = (cuerpo: Record<string, unknown>, headers: Record<string, string> = cookie) =>
  app.inject({ method: "POST", url: "/api/expedientes", headers, payload: cuerpo });
const propuesta = (consulta: string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "GET", url: `/api/expedientes/alta/propuesta?${consulta}`, headers });

/** Un AM válido sin padre, como lo rellenaría quien da el alta. */
const AM_NUEVO = {
  ...CUERPO_VACIO,
  tipoAlta: "am",
  idexpedientepadre: null,
  titulo: "Nuevo AM",
  codexp: "AM/NUEVO",
  ambito: "Defensa",
  aplicaestado: "Sí",
  agedys: "no",
};

async function cabecera(id: number): Promise<Fila> {
  const { rows } =
    await sql<Fila>`SELECT *, to_char(fechacreacion, 'YYYY-MM-DD HH24:MI:SS') AS creada
    FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${id}`.execute(bd.db);
  return rows[0] as Fila;
}
const total = async () =>
  Number(
    (
      await sql<{ n: string }>`SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes`.execute(
        bd.db,
      )
    ).rows[0]?.n,
  );

/** Las columnas de responsables principales de un expediente y sus filas en las dos tablas. */
async function responsablesDe(id: number) {
  const c = await cabecera(id);
  const filas = async (tabla: string) =>
    (
      await sql`SELECT idusuario, esprincipal FROM ${sql.table(`expedientes_legacy.${tabla}`)}
        WHERE idexpediente = ${id}`.execute(bd.db)
    ).rows;
  return {
    columnas: [c.idresponsablecalidad, c.idresponsableseguridad],
    calidad: await filas("tbexpedientesrespcalidad"),
    seguridad: await filas("tbexpedientesrespseguridad"),
  };
}
const SIN_RESPONSABLES = { columnas: [null, null], calidad: [], seguridad: [] };

describe("permisos", () => {
  it("una cuenta de consulta (Técnico) no puede dar de alta ni pedir la propuesta", async () => {
    const antes = await total();
    const tecnico = await sesionDe(app, CONSULTA);
    const res = await alta(AM_NUEVO, tecnico);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: MENSAJES_ALTA.soloPerfil });
    expect((await propuesta("tipo=am", tecnico)).statusCode).toBe(403);
    expect(await total()).toBe(antes);
  });
});

describe("alta sin padre (Registrar con p_ExpedienteAlInicio Is Nothing)", () => {
  it("un AM queda con las banderas, los cálculos, la cadena PECAL y la creación del legacy", async () => {
    const res = await alta(AM_NUEVO);
    expect(res.statusCode, res.body).toBe(201);
    const { id, estado, avisos: av } = res.json();
    expect(estado).toBe("Oferta");
    expect(av).toEqual([]);
    const c = await cabecera(id);
    expect(c).toMatchObject({
      idexpedientepadre: null,
      titulo: "Nuevo AM",
      codexp: "AM/NUEVO",
      esam: "Sí",
      eslote: "No",
      esbasado: "No",
      esexpediente: "No",
      tipo: "Acuerdo Marco",
      tipoinforme: "AM",
      estado: "Oferta",
      postagedo: "Sí",
      hpsaplica: "No",
      agedysaplica: "No",
      agedysgenerico: null,
      ordinal: null,
      nemotecnico: null,
      aplicatareas4h: null,
      contratistaprincipal: "",
      cadenapecal: null,
      pecal: "No",
      creada: "2026-12-14 11:00:00",
      idusuariocreacion: String(TRAMITADORA1_ID.lanzadera),
      fechaultimocambio: null,
    });
    const ultimo = await sql<Fila>`SELECT idexpediente, idusuariocambio
      FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    expect(ultimo.rows).toEqual([{ idexpediente: id, idusuariocambio: TRAMITADORA1_ID.lanzadera }]);
    expect(avisos).toEqual([id]);
  });

  it("«Aplica HPS» no se elige en el alta: No sin padre, el del padre en un derivado y Sí en el ámbito HPS", async () => {
    const guardado = async (cuerpo: object) => {
      const res = await alta({ ...AM_NUEVO, ...cuerpo });
      expect(res.statusCode, res.body).toBe(201);
      return (await cabecera(res.json().id)).hpsaplica;
    };
    expect(await guardado({ hpsaplica: "Sí" })).toBe("No");
    expect(await guardado({ titulo: "A2", codexp: "A/2", ambito: "HPS", hpsaplica: "No" })).toBe(
      "Sí",
    );
    await q(sql`UPDATE expedientes_legacy.tbexpedientes SET hpsaplica = 'Sí'
      WHERE idexpediente = ${AM}`);
    const lote = { tipoAlta: "lote", idexpedientepadre: AM, titulo: "A3", codexp: "A/3" };
    expect(await guardado({ ...lote, hpsaplica: "No" })).toBe("Sí");
  });

  it("los saltos de línea de los textos largos se guardan como CR+LF", async () => {
    const res = await alta({ ...AM_NUEVO, objetocontrato: "a\nb", observaciones: "c\r\nd" });
    expect(res.statusCode, res.body).toBe(201);
    expect(await cabecera(res.json().id)).toMatchObject({
      objetocontrato: "a\r\nb",
      observaciones: "c\r\nd",
    });
  });

  it("un lote sin AM no necesita código y un individual queda como Expediente individual", async () => {
    const lote = await alta({ ...AM_NUEVO, tipoAlta: "lote", codexp: "", titulo: "Lote suelto" });
    expect(lote.statusCode, lote.body).toBe(201);
    expect(await cabecera(lote.json().id)).toMatchObject({
      ...banderas("No", "Sí", "No", "No"),
      tipo: "Lote",
      tipoinforme: "Lote",
      codexp: null,
    });
    const ind = await alta({ ...AM_NUEVO, tipoAlta: "individual", titulo: "Individual nuevo" });
    expect(ind.statusCode, ind.body).toBe(201);
    expect(await cabecera(ind.json().id)).toMatchObject({
      ...banderas("No", "No", "No", "Sí"),
      tipo: "Expediente individual",
      tipoinforme: "C",
    });
  });

  it("MotivoNoOK: en un alta la unicidad se mira siempre y no se guarda nada", async () => {
    const antes = await total();
    const titulo = await alta({ ...AM_NUEVO, titulo: "acuerdo MARCO" });
    expect(titulo.statusCode).toBe(409);
    expect(titulo.json()).toEqual({ error: `El Título ya existe en el Expediente ID: ${AM}` });
    const pedido = await alta({ ...AM_NUEVO, npedido: "PED-AM" });
    expect(pedido.json()).toEqual({ error: `El NPedido ya existe en el Expediente ID: ${AM}` });
    const codigo = await alta({ ...AM_NUEVO, codexp: "" });
    expect(codigo.json()).toEqual({
      error: "El código de Expediente es obligatorio (salvo para Lotes)",
    });
    expect(await total()).toBe(antes);
    expect(avisos).toEqual([]);
  });

  it("AM e individual no admiten padre; un basado lo exige", async () => {
    const amConPadre = await alta({ ...AM_NUEVO, idexpedientepadre: AM });
    expect(amConPadre.statusCode).toBe(400);
    expect(amConPadre.json()).toEqual({ error: MENSAJES_ALTA.sinPadre });
    const basado = await alta({ ...AM_NUEVO, tipoAlta: "basado" });
    expect(basado.statusCode).toBe(400);
    expect(basado.json()).toEqual({ error: MENSAJES_ALTA.basadoSinPadre });
  });
});

describe("propuesta de un derivado (Form_FormExpedienteAltaTipo.cls:110-185)", () => {
  it("un lote del AM: ordinal siguiente, nemotécnico y título propuestos, lo demás heredado o vacío", async () => {
    const res = await propuesta(`tipo=lote&padre=${AM}`);
    expect(res.statusCode, res.body).toBe(200);
    const { cuerpo, edicion, tituloPadre } = res.json();
    expect(tituloPadre).toBe("Acuerdo marco");
    expect(edicion.banderas).toEqual(banderas("No", "Sí", "No", "No"));
    expect(cuerpo).toMatchObject({
      ordinal: "03",
      nemotecnico: "NEM-AM_L03",
      titulo: "L3 del Acuerdo marco",
      codexp: "",
      codexplargo: "",
      importelicitacion: null,
      importecontratacion: null,
      observaciones: "",
      fechaadjudicacion: "",
      fechafincontrato: "",
      garantiameses: "",
      postagedo: "Sí",
      npedido: "PED-AM",
      codproyecto: "PROY-AM",
      cods4h: "S4H-AM",
      objetocontrato: "Objeto AM",
      agedys: "normal",
      idorganocontratacion: 9401,
      idejercito: 9401,
    });
  });

  it("un basado de un lote sin basados: ordinal 01 y nemotécnico con el ejército", async () => {
    await q(
      sql`UPDATE expedientes_legacy.tbexpedientes SET idejercito = 9401 WHERE idexpediente = ${LOTE_2}`,
    );
    const res = await propuesta(`tipo=basado&padre=${LOTE_2}`);
    expect(res.json().cuerpo).toMatchObject({
      ordinal: "01",
      nemotecnico: "NEM-AM_L02_CB01_Tierra",
      titulo: "CB1 del Lote 2",
    });
  });

  it("solo se deriva de un padre válido", async () => {
    expect((await propuesta(`tipo=lote&padre=${LOTE_1}`)).json()).toEqual({
      error: MENSAJES_ALTA.padreNoValido,
    });
    expect((await propuesta(`tipo=basado&padre=${IND}`)).json()).toEqual({
      error: MENSAJES_ALTA.padreNoValido,
    });
    expect((await propuesta("tipo=lote&padre=8999")).statusCode).toBe(404);
  });
});

describe("EXP-080: Nº de lote / Nº de basado propuesto y aviso de número repetido", () => {
  const ordinalPropuesto = async (consulta: string) =>
    (await propuesta(consulta)).json().cuerpo.ordinal;
  const ordinalesDe = async (padre: number) =>
    (
      await sql<{ ordinal: string | null }>`SELECT ordinal FROM expedientes_legacy.tbexpedientes
        WHERE idexpedientepadre = ${padre} ORDER BY idexpediente`.execute(bd.db)
    ).rows.map((r) => r.ordinal);

  describe("propuesta (Form_FormExpedienteAltaTipo.cls:140-159, UltimoLoteDerivado / UltimoBasadoDerivado)", () => {
    it("lotes 01, 02 y 03: propone el 04 con su nemotécnico y su título", async () => {
      const res = await propuesta(`tipo=lote&padre=${AM_ORD}`);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().cuerpo).toMatchObject({
        ordinal: "04",
        nemotecnico: "NEM-O_L04",
        titulo: "L4 del AM NEM-O",
      });
    });

    it("el basado del AM solo cuenta los basados del AM (el «07»), no los lotes ni los basados del lote", async () => {
      expect(await ordinalPropuesto(`tipo=basado&padre=${AM_ORD}`)).toBe("08");
    });

    it("con un último ordinal no numérico («x» ordena por encima de los dígitos) propone el 01", async () => {
      expect(await ordinalPropuesto(`tipo=basado&padre=${LOTE_ORD_02}`)).toBe("01");
      expect(await ordinalPropuesto(`tipo=lote&padre=${AM_X}`)).toBe("01");
    });

    it("el basado del AM_X no cuenta el lote «x»: el 05 da el 06", async () => {
      expect(await ordinalPropuesto(`tipo=basado&padre=${AM_X}`)).toBe("06");
    });

    it('borde 99 → 100 (Format(100, "00") no recorta)', async () => {
      const res = await propuesta(`tipo=lote&padre=${AM_99}`);
      expect(res.json().cuerpo).toMatchObject({ ordinal: "100", nemotecnico: "NEM-99_L100" });
    });

    it("sin derivados propone el 01, para lote y para basado", async () => {
      expect(await ordinalPropuesto(`tipo=lote&padre=${AM_VACIO}`)).toBe("01");
      expect(await ordinalPropuesto(`tipo=basado&padre=${AM_VACIO}`)).toBe("01");
    });
  });

  describe("alta de un derivado: el aviso de «Ordinal_AfterUpdate» no bloquea y solo salta si se escribe el número", () => {
    const darDeAlta = async (consulta: string, cambios: Record<string, unknown> = {}) => {
      const { cuerpo } = (await propuesta(consulta)).json();
      const tipoAlta = consulta.includes("tipo=lote") ? "lote" : "basado";
      const padre = Number(consulta.split("padre=")[1]);
      return alta({
        ...cuerpo,
        tipoAlta,
        idexpedientepadre: padre,
        codexp: tipoAlta === "basado" ? "CB/NUEVO" : "",
        ...cambios,
      });
    };

    it("un número escrito que ya usa un hermano avisa con su código y crea el expediente", async () => {
      const res = await darDeAlta(`tipo=basado&padre=${LOTE_ORD_02}`, {
        ordinal: "3",
        nemotecnico: "NEM-O_L02_CB03-nuevo",
      });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().avisos).toEqual(["El número ya ha sido usado para el Expediente : CB/O3"]);
      expect((await cabecera(res.json().id)).ordinal).toBe("03");
    });

    it("el número propuesto sin tocar no avisa, aunque lo use un hermano (el Access lo pone por código, sin AfterUpdate)", async () => {
      const antes = await ordinalesDe(LOTE_ORD_02);
      const res = await darDeAlta(`tipo=basado&padre=${LOTE_ORD_02}`);
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().avisos).toEqual([]);
      expect((await ordinalesDe(LOTE_ORD_02)).sort()).toEqual([...antes, "01"].sort());
    });

    it("un número libre no avisa; el 100 propuesto se guarda con tres cifras", async () => {
      let res = await darDeAlta(`tipo=lote&padre=${AM_ORD}`);
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().avisos).toEqual([]);
      res = await darDeAlta(`tipo=lote&padre=${AM_99}`);
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().avisos).toEqual([]);
      expect((await cabecera(res.json().id)).ordinal).toBe("100");
    });

    it("el aviso mira a los hermanos de cualquier tipo: un lote con el número de un basado del AM avisa del basado", async () => {
      const res = await darDeAlta(`tipo=lote&padre=${AM_ORD}`, { ordinal: "07" });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().avisos).toEqual(["El número ya ha sido usado para el Expediente : CB/O7"]);
    });

    it("sin número se crea sin aviso y con el ordinal vacío (NULL)", async () => {
      const res = await darDeAlta(`tipo=lote&padre=${AM_ORD}`, {
        ordinal: "",
        nemotecnico: "NEM-O_L",
      });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().avisos).toEqual([]);
      expect((await cabecera(res.json().id)).ordinal).toBeNull();
    });

    it("un número no numérico se rechaza sin escribir nada (MotivoNoOK)", async () => {
      const antes = await total();
      const res = await darDeAlta(`tipo=lote&padre=${AM_ORD}`, { ordinal: "abc" });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: "El ordinal ha de ser un valor numérico" });
      expect(await total()).toBe(antes);
    });

    it("«Ver como» no da de alta ni propone en el alta: no cambia ningún ordinal", async () => {
      const antes = await ordinalesDe(AM_ORD);
      const tecnico = await sesionDe(app, CONSULTA);
      expect((await propuesta(`tipo=lote&padre=${AM_ORD}`, tecnico)).statusCode).toBe(403);
      expect(await ordinalesDe(AM_ORD)).toEqual(antes);
    });
  });
});

describe("alta de un derivado: las colecciones del padre (EstablecerDTODeExpediente)", () => {
  async function altaLote() {
    const { cuerpo } = (await propuesta(`tipo=lote&padre=${AM}`)).json();
    const res = await alta({
      ...cuerpo,
      tipoAlta: "lote",
      idexpedientepadre: AM,
      npedido: "",
      codproyecto: "",
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().id as number;
  }

  it("la propuesta tal cual repite los códigos heredados y el legacy la rechaza igual", async () => {
    const { cuerpo } = (await propuesta(`tipo=lote&padre=${AM}`)).json();
    const res = await alta({ ...cuerpo, tipoAlta: "lote", idexpedientepadre: AM });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: `El NPedido ya existe en el Expediente ID: ${AM}` });
  });

  it("copia comerciales, CPV, PECAL, RAC y lugares con catálogo y sin repetidos, y no hitos, modificados ni anualidades", async () => {
    const id = await altaLote();
    const cuenta = async (t: string, col: string) =>
      (
        await sql<{
          v: number;
        }>`SELECT ${sql.ref(col)} AS v FROM ${sql.table(`expedientes_legacy.${t}`)}
          WHERE idexpediente = ${id} ORDER BY ${sql.ref(col)}`.execute(bd.db)
      ).rows.map((r) => r.v);
    expect(await cuenta("tbexpedientescomerciales", "idcomercial")).toEqual([9401, 9402]);
    expect(await cuenta("tbexpedientescpvs", "idcpv")).toEqual([9401]);
    expect(await cuenta("tbexpedientespecal", "idpecal")).toEqual([9401]);
    expect(await cuenta("tbexpedientesracs", "idrac")).toEqual([9401]);
    expect(await cuenta("tbexpedienteslugaresejecucion", "idlugarejecucion")).toEqual([9401]);
    expect(await cuenta("tbexpedienteshitos", "idhitoexpediente")).toEqual([]);
    expect(await cuenta("tbexpedientesmodificados", "idexpedientemodificado")).toEqual([]);
    expect(await cuenta("tbexpedientesanualidades", "idanualidad")).toEqual([]);
    expect(await cabecera(id)).toMatchObject({
      idexpedientepadre: AM,
      ...banderas("No", "Sí", "No", "No"),
      tipo: "Lote",
      ordinal: "03",
      nemotecnico: "NEM-AM_L03",
      titulo: "L3 del Acuerdo marco",
      cadenapecal: "PECAL 1",
      pecal: "Sí",
      postagedo: "Sí",
      fechaadjudicacion: null,
      garantiameses: null,
      fechafingarantia: null,
    });
  });

  it("los responsables pasan por NormalizarFlagSiNo y cada persona queda una vez (RegistraResponsable)", async () => {
    const id = await altaLote();
    const { rows } = await sql<Fila>`SELECT idusuario, esjefeproyecto, correosiempre, espreventa
      FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpediente = ${id}
      ORDER BY idexpedienteresponsable`.execute(bd.db);
    expect(rows).toEqual([
      {
        idusuario: TRAMITADORA1_ID.lanzadera,
        esjefeproyecto: "Sí",
        correosiempre: "No",
        espreventa: "No",
      },
      {
        idusuario: ADMIN1_ID.lanzadera,
        esjefeproyecto: "No",
        correosiempre: "Sí",
        espreventa: "No",
      },
    ]);
  });

  it("el árbol se copia con la jerarquía remapeada, los roles de AsignarRolPorTipo y el contratista principal recalculado", async () => {
    const id = await altaLote();
    const { rows } = await sql<Fila>`SELECT x.idsuministrador, p.idsuministrador AS padre,
        x.contratistaprincipal, x.subcontratista, x.descripcon
      FROM expedientes_legacy.tbexpedientessuministradores x
      LEFT JOIN expedientes_legacy.tbexpedientessuministradores p
        ON p.idexpedientesuministrador = x.idpadre
      WHERE x.idexpediente = ${id} ORDER BY x.idsuministrador`.execute(bd.db);
    expect(rows).toEqual([
      {
        idsuministrador: 9401,
        padre: null,
        contratistaprincipal: "Sí",
        subcontratista: "No",
        descripcon: "Adjudicatario",
      },
      {
        idsuministrador: 9402,
        padre: 9401,
        contratistaprincipal: "No",
        subcontratista: "Sí",
        descripcon: "Subcontratista",
      },
      {
        idsuministrador: 9403,
        padre: null,
        contratistaprincipal: "No",
        subcontratista: "Sí",
        descripcon: "Participación Telefónica",
      },
    ]);
    const padres = await sql<{ n: string }>`SELECT count(*) AS n
      FROM expedientes_legacy.tbexpedientessuministradores x
      JOIN expedientes_legacy.tbexpedientessuministradores p ON p.idexpedientesuministrador = x.idpadre
      WHERE x.idexpediente = ${id} AND p.idexpediente <> ${id}`.execute(bd.db);
    expect(Number(padres.rows[0]?.n)).toBe(0);
    expect((await cabecera(id)).contratistaprincipal).toBe("Sí");
  });

  it("un ordinal ya usado avisa pero no impide el alta", async () => {
    const { cuerpo } = (await propuesta(`tipo=lote&padre=${AM}`)).json();
    const res = await alta({
      ...cuerpo,
      tipoAlta: "lote",
      idexpedientepadre: AM,
      npedido: "",
      codproyecto: "",
      ordinal: "02",
      nemotecnico: "NEM-AM_L02B",
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().avisos).toEqual([
      "El número ya ha sido usado para el Expediente : NEM-AM_L02",
    ]);
  });
});

describe("suplantación (el resolutor de identidad, como en Registrar)", () => {
  async function suplantar(modo: "ver" | "actuar") {
    const headers = await sesionDe(app, ADMIN1);
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: TRAMITADORA1_ID.id, motivo: "Revisar un alta", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers,
        payload: { motivo: "Dar un alta" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return headers;
  }

  it("«Ver como» no da de alta: 403 de solo lectura, sin filas ni aviso", async () => {
    const antes = await total();
    const res = await alta(AM_NUEVO, await suplantar("ver"));
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toMatch(/^Solo lectura/);
    expect(await total()).toBe(antes);
    expect(avisos).toEqual([]);
  });

  it("«Actuar como» sin confirmar da 428; confirmando, crea a nombre del sujeto", async () => {
    const headers = await suplantar("actuar");
    const antes = await total();
    expect((await alta(AM_NUEVO, headers)).statusCode).toBe(428);
    expect(await total()).toBe(antes);
    const res = await alta(AM_NUEVO, { ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode, res.body).toBe(201);
    expect((await cabecera(res.json().id)).idusuariocreacion).toBe(
      String(TRAMITADORA1_ID.lanzadera),
    );
  });
});

describe("más reglas del alta", () => {
  it("los mensajes de unicidad de los demás campos", async () => {
    const casos: [Record<string, string>, string][] = [
      [{ codexp: "am/9411" }, "El Código corto"],
      [{ codexplargo: "LARGO-AM" }, "El Código Largo"],
      [{ nemotecnico: "NEM-AM" }, "El Nemotécnico"],
      [{ codproyecto: "PROY-AM" }, "El Código de Proyecto"],
    ];
    for (const [cambio, mensaje] of casos) {
      const res = await alta({ ...AM_NUEVO, ...cambio });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: `${mensaje} ya existe en el Expediente ID: ${AM}` });
    }
  });

  it("un derivado rechazado no deja filas hijas, último cambio ni aviso", async () => {
    const { cuerpo } = (await propuesta(`tipo=lote&padre=${AM}`)).json();
    const res = await alta({ ...cuerpo, tipoAlta: "lote", idexpedientepadre: AM });
    expect(res.statusCode).toBe(409);
    const hijos = await sql<{
      n: string;
    }>`SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes
      WHERE idexpedientepadre = ${AM}`.execute(bd.db);
    expect(Number(hijos.rows[0]?.n)).toBe(2);
    for (const t of HIJAS) {
      const { rows } = await sql<{ n: string }>`SELECT count(*) AS n
        FROM ${sql.table(`expedientes_legacy.${t}`)} x
        LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = x.idexpediente
        WHERE e.idexpediente IS NULL OR e.idexpedientepadre = ${AM}`.execute(bd.db);
      expect(Number(rows[0]?.n), t).toBe(0);
    }
    const ultimo = await sql`SELECT 1 FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    expect(ultimo.rows).toHaveLength(0);
    expect(avisos).toEqual([]);
  });

  it("un derivado adjudicado que hereda PECAL exige Responsable de Calidad, y el mensaje dice cómo seguir", async () => {
    const { cuerpo } = (await propuesta(`tipo=lote&padre=${AM}`)).json();
    const antes = await total();
    const res = await alta({
      ...cuerpo,
      tipoAlta: "lote",
      idexpedientepadre: AM,
      npedido: "",
      codproyecto: "",
      fechaadjudicacion: "2026-11-01",
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error:
        "Expediente adjudicado con PECAL requiere un Responsable de Calidad. Cree el expediente sin fecha de adjudicación, asigne el responsable en «Entidades» y registre después la adjudicación.",
    });
    expect(await total()).toBe(antes);
  });

  it("un alta espera a la que está en curso y ve su título: se rechaza como duplicado", async () => {
    let listo!: () => void;
    let liberar!: () => void;
    const tomado = new Promise<void>((r) => {
      listo = r;
    });
    const soltar = new Promise<void>((r) => {
      liberar = r;
    });
    const enCurso = bd.db.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(hashtext(${CLAVE_BLOQUEO_ALTA}))`.execute(trx);
      await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, esam, eslote,
          esbasado, esexpediente) VALUES (${AJENO}, 'Simultáneo', 'Sí', 'No', 'No', 'No')`.execute(
        trx,
      );
      listo();
      await soltar;
    });
    await tomado;
    let resuelta = false;
    const peticion = alta({ ...AM_NUEVO, titulo: "Simultáneo" }).then((r) => {
      resuelta = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(resuelta).toBe(false);
    liberar();
    await enCurso;
    const res = await peticion;
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: `El Título ya existe en el Expediente ID: ${AJENO}` });
  });

  it("un basado del AM por POST: normalización, valores heredados escritos, aviso y creación", async () => {
    await q(sql`UPDATE expedientes_legacy.tbexpedientes SET idresponsableseguridad = ${ADMIN1_ID.lanzadera}
      WHERE idexpediente = ${AM}`);
    const { cuerpo } = (await propuesta(`tipo=basado&padre=${AM}`)).json();
    const res = await alta({
      ...cuerpo,
      tipoAlta: "basado",
      idexpedientepadre: AM,
      npedido: "",
      codproyecto: "",
      codexp: "CB/1",
      ordinal: "3",
      ambito: "HPS",
      hpsaplica: "No",
      postagedo: "",
      aplicatareas4h: "",
    });
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json().id;
    expect(await cabecera(id)).toMatchObject({
      ...banderas("No", "No", "Sí", "No"),
      tipo: "Contrato Basado de AM",
      tipoinforme: "Basado",
      ordinal: "03",
      hpsaplica: "Sí",
      postagedo: "Sí",
      aplicatareas4h: null,
      cods4h: "S4H-AM",
      idresponsableseguridad: ADMIN1_ID.lanzadera,
      creada: "2026-12-14 11:00:00",
    });
    expect(avisos).toEqual([id]);
  });

  it("por POST: padre inexistente 404, padre no válido 409 y combo fuera de lista 400, sin filas", async () => {
    const antes = await total();
    const inexistente = await alta({ ...AM_NUEVO, tipoAlta: "lote", idexpedientepadre: 8999 });
    expect(inexistente.statusCode).toBe(404);
    expect(inexistente.json()).toEqual({ error: MENSAJES_ALTA.padreNoEncontrado });
    const noValido = await alta({ ...AM_NUEVO, tipoAlta: "basado", idexpedientepadre: IND });
    expect(noValido.statusCode).toBe(409);
    expect(noValido.json()).toEqual({ error: MENSAJES_ALTA.padreNoValido });
    const combo = await alta({ ...AM_NUEVO, idorganocontratacion: 9999 });
    expect(combo.statusCode).toBe(400);
    expect(combo.json()).toEqual({ error: "Parámetros no válidos: idorganocontratacion." });
    expect(await total()).toBe(antes);
    expect(avisos).toEqual([]);
  });
  it("un alta sin padre no lleva responsables de calidad ni de seguridad, y el cuerpo no los puede mandar", async () => {
    const antes = await total();
    for (const campo of ["idresponsablecalidad", "idresponsableseguridad"]) {
      const res = await alta({ ...AM_NUEVO, [campo]: TRAMITADORA1_ID.lanzadera });
      expect(res.statusCode, campo).toBe(400);
      expect(res.json()).toEqual({
        error:
          "Esta pantalla está desactualizada y no se ha guardado nada. Recargue la página y vuelva a introducir los cambios.",
      });
    }
    expect(await total()).toBe(antes);
    expect(avisos).toEqual([]);

    const res = await alta({ ...AM_NUEVO, tipoAlta: "individual" });
    expect(res.statusCode, res.body).toBe(201);
    expect(await responsablesDe(res.json().id)).toEqual(SIN_RESPONSABLES);
  });
});

describe("EXP-088: el acceso a SharePoint de un alta es un enlace http(s) válido", () => {
  it("un valor que no es un enlace se rechaza (409) y no se guarda nada", async () => {
    const antes = await total();
    for (const valor of ["texto libre", "javascript:alert(1)", "\\\\servidor\\carpeta"]) {
      const res = await alta({ ...AM_NUEVO, accesosharepoint: valor });
      expect(res.statusCode, valor).toBe(409);
      expect(res.json()).toEqual({
        error: "El acceso a SharePoint debe ser un enlace http o https válido.",
      });
    }
    expect(await total()).toBe(antes);
    expect(avisos).toEqual([]);
  });

  it("un enlace https se guarda, y vacío también vale", async () => {
    const con = await alta({ ...AM_NUEVO, accesosharepoint: " https://ejemplo.invalid/nuevo " });
    expect(con.statusCode, con.body).toBe(201);
    expect((await cabecera(con.json().id)).accesosharepoint).toBe("https://ejemplo.invalid/nuevo");
    const sin = await alta({
      ...AM_NUEVO,
      titulo: "Sin enlace",
      codexp: "AM/SIN",
      accesosharepoint: "",
    });
    expect(sin.statusCode, sin.body).toBe(201);
    expect((await cabecera(sin.json().id)).accesosharepoint).toBeNull();
  });
});

describe("derivados con responsable de calidad o seguridad de baja", () => {
  const BAJA_CALIDAD = 9451;
  const BAJA_SEGURIDAD = 9452;
  const ACTIVA_CALIDAD = 9453;
  const ACTIVA_SEGURIDAD = 9454;

  const limpiarUsuariosPrueba = async () => {
    await q(
      sql`DELETE FROM expedientes_legacy.tbexpedientesrespcalidad
        WHERE idusuario IN (${BAJA_CALIDAD}, ${BAJA_SEGURIDAD}, ${ACTIVA_CALIDAD}, ${ACTIVA_SEGURIDAD})`,
    );
    await q(
      sql`DELETE FROM expedientes_legacy.tbexpedientesrespseguridad
        WHERE idusuario IN (${BAJA_CALIDAD}, ${BAJA_SEGURIDAD}, ${ACTIVA_CALIDAD}, ${ACTIVA_SEGURIDAD})`,
    );
    await q(
      sql`DELETE FROM expedientes_legacy.tbresponsablesporrol
        WHERE idresponsableporrol IN (9451, 9452)`,
    );
    await q(
      sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones
        WHERE id IN (${BAJA_CALIDAD}, ${BAJA_SEGURIDAD}, ${ACTIVA_CALIDAD}, ${ACTIVA_SEGURIDAD})`,
    );
  };

  afterEach(limpiarUsuariosPrueba);

  it("padre con responsables de baja, con el rol o sin él: los combos no los ofrecen, pero el derivado los hereda", async () => {
    await q(sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, nombre, fechabaja)
      VALUES (${BAJA_CALIDAD}, 'baja01@ejemplo.invalid', 'Persona Baja01', '2026-01-15'),
             (${BAJA_SEGURIDAD}, 'baja02@ejemplo.invalid', 'Persona Baja02', '2026-01-15')`);
    await q(sql`INSERT INTO expedientes_legacy.tbresponsablesporrol (idresponsableporrol, idusuario, rol)
      VALUES (9451, ${BAJA_CALIDAD}, 'Calidad'), (9452, ${BAJA_SEGURIDAD}, 'Seguridad')`);
    await q(sql`UPDATE expedientes_legacy.tbexpedientes
      SET idresponsablecalidad = ${BAJA_CALIDAD}, idresponsableseguridad = ${BAJA_SEGURIDAD}
      WHERE idexpediente = ${AM}`);

    for (const tipo of ["lote", "basado"] as const) {
      // El segundo, además, ya no tiene el rol.
      if (tipo === "basado") {
        await q(sql`DELETE FROM expedientes_legacy.tbresponsablesporrol
          WHERE idresponsableporrol IN (9451, 9452)`);
      }
      const { cuerpo, edicion } = (await propuesta(`tipo=${tipo}&padre=${AM}`)).json();
      expect(edicion.calidad.map((o: { id: number }) => o.id)).not.toContain(BAJA_CALIDAD);
      expect(edicion.seguridad.map((o: { id: number }) => o.id)).not.toContain(BAJA_SEGURIDAD);
      const res = await alta({
        ...cuerpo,
        tipoAlta: tipo,
        idexpedientepadre: AM,
        npedido: "",
        codproyecto: "",
        codexp: `DER-BAJA-${tipo}`,
      });
      expect(res.statusCode, `${tipo}: ${res.body}`).toBe(201);
      expect(await responsablesDe(res.json().id)).toEqual({
        columnas: [BAJA_CALIDAD, BAJA_SEGURIDAD],
        calidad: [{ idusuario: BAJA_CALIDAD, esprincipal: -1 }],
        seguridad: [{ idusuario: BAJA_SEGURIDAD, esprincipal: -1 }],
      });
    }
  });

  it("padre con responsables activos, aunque no tengan el rol: el derivado hereda los dos como principales", async () => {
    await q(sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, nombre, fechabaja)
      VALUES (${ACTIVA_CALIDAD}, 'activa01@ejemplo.invalid', 'Persona Activa01', NULL),
             (${ACTIVA_SEGURIDAD}, 'activa02@ejemplo.invalid', 'Persona Activa02', NULL)`);
    await q(sql`UPDATE expedientes_legacy.tbexpedientes
      SET idresponsablecalidad = ${ACTIVA_CALIDAD}, idresponsableseguridad = ${ACTIVA_SEGURIDAD}
      WHERE idexpediente = ${AM}`);

    const { cuerpo, edicion } = (await propuesta(`tipo=basado&padre=${AM}`)).json();
    expect(cuerpo).not.toHaveProperty("idresponsablecalidad");
    expect(cuerpo).not.toHaveProperty("idresponsableseguridad");
    expect(edicion.calidad).toContainEqual({ id: ACTIVA_CALIDAD, nombre: "Persona Activa01" });
    expect(edicion.seguridad).toContainEqual({ id: ACTIVA_SEGURIDAD, nombre: "Persona Activa02" });

    // Adjudicado y con el PECAL del padre: la regla se cumple con el responsable de calidad heredado.
    const res = await alta({
      ...cuerpo,
      tipoAlta: "basado",
      idexpedientepadre: AM,
      npedido: "",
      codproyecto: "",
      codexp: "DER-ACT/1",
      fechaadjudicacion: "2026-11-01",
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(await responsablesDe(res.json().id)).toEqual({
      columnas: [ACTIVA_CALIDAD, ACTIVA_SEGURIDAD],
      calidad: [{ idusuario: ACTIVA_CALIDAD, esprincipal: -1 }],
      seguridad: [{ idusuario: ACTIVA_SEGURIDAD, esprincipal: -1 }],
    });
  });

  it("editar un expediente existente con responsables de baja los conserva en combos y al guardar", async () => {
    await q(sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, nombre, fechabaja)
      VALUES (${BAJA_CALIDAD}, 'baja01@ejemplo.invalid', 'Persona Baja01', '2026-01-15'),
             (${BAJA_SEGURIDAD}, 'baja02@ejemplo.invalid', 'Persona Baja02', '2026-01-15')`);
    await q(sql`UPDATE expedientes_legacy.tbexpedientes
      SET idresponsablecalidad = ${BAJA_CALIDAD}, idresponsableseguridad = ${BAJA_SEGURIDAD}
      WHERE idexpediente = ${AM}`);

    const edicionRes = await app.inject({ url: `/api/expedientes/${AM}/edicion`, headers: cookie });
    expect(edicionRes.statusCode).toBe(200);
    const edicion = edicionRes.json();
    expect(edicion.calidad).toContainEqual({ id: BAJA_CALIDAD, nombre: "Persona Baja01" });
    expect(edicion.seguridad).toContainEqual({ id: BAJA_SEGURIDAD, nombre: "Persona Baja02" });

    const guardarRes = await app.inject({
      method: "PUT",
      url: `/api/expedientes/${AM}`,
      headers: cookie,
      payload: {
        ...CUERPO_VACIO,
        ambito: "Defensa",
        aplicaestado: "Sí",
        agedys: "normal",
        hpsaplica: "No",
        codexp: "AM/9411",
        codexplargo: "LARGO-AM",
        titulo: "Acuerdo marco",
        objetocontrato: "Objeto AM",
        idgradoclasificacion: 9401,
        nemotecnico: "NEM-AM",
        idorganocontratacion: 9401,
        idejercito: 9401,
        idoficinaprograma: 9401,
        cods4h: "S4H-AM",
        npedido: "PED-AM",
        codproyecto: "PROY-AM",
        codigoactividad: "ACT-AM",
        accesosharepoint: "https://ejemplo.invalid/am",
        observaciones: "Obs AM actualizada",
        postagedo: "No",
        aplicatareas4h: "No",
        fechaadjudicacion: "2026-03-01",
        fechainiciocontrato: "2026-04-01",
        fechafincontrato: "2027-06-30",
        garantiameses: "12",
      },
    });
    expect(guardarRes.statusCode, guardarRes.body).toBe(200);
    expect(await cabecera(AM)).toMatchObject({
      idresponsablecalidad: BAJA_CALIDAD,
      idresponsableseguridad: BAJA_SEGURIDAD,
      observaciones: "Obs AM actualizada",
    });
  });
});
