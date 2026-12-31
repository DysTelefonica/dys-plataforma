import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { PuertoDependenciasExternas } from "../src/server/dependencias-externas/puerto.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import type { PuertoAvisoCambioE2E } from "../src/server/notificar-e2e.js";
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
 * Registrar un expediente existente (Form_FormExpediente.cls:36-85 y ExpedienteOperaciones.cls
 * :28-625, MotivoNoOK :861-1100): PUT de la cabecera (General y Fechas) con los recálculos, la
 * escritura de TbExpedientes (vacío = NULL), la caché de entidades en el ámbito Todo, el aviso a E2E
 * tras confirmar y el último cambio. Cada valor esperado está escrito a mano.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
/** Lo que el puerto de aviso a E2E ha recibido, y el título que se veía en la base en ese momento. */
let avisos: { expediente: number; tituloVisible: string | null }[];
let fallaElAviso = false;
let dpds: string[] = [];

const TRAMITADORA1_ID = { id: 0, lanzadera: 0 };
const ADMIN1_ID = { id: 0, lanzadera: 0 };

const AM = 9311;
const LOTE_A = 9312;
const LOTE_B = 9313;
const IND = 9314;
const OTRO = 9315;
const VENCIDO = 9316;
const IDS = [AM, LOTE_A, LOTE_B, IND, OTRO, VENCIDO] as const;

/** El cuerpo que envía la ficha sin tocar nada: lo mismo que está guardado en IND. */
const BASE = {
  ambito: "Defensa",
  aplicaestado: "Sí",
  agedys: "no",
  hpsaplica: "No",
  codexp: "EXP/9314",
  codexplargo: "LARGO-9314",
  importelicitacion: 1000.5,
  importecontratacion: 900,
  titulo: "Expediente base",
  objetocontrato: "Objeto del contrato",
  idgradoclasificacion: 9301,
  nemotecnico: "NEM-9314",
  ordinal: "",
  idorganocontratacion: 9301,
  idejercito: 9301,
  idoficinaprograma: 9301,
  cods4h: "S4H-9314",
  npedido: "PED-9314",
  codproyecto: "PROY-9314",
  codigoactividad: "ACT-1",
  accesosharepoint: "",
  observaciones: "Observaciones",
  postagedo: "Sí",
  aplicatareas4h: "No",
  fechainiciolicitacion: "2026-01-10",
  fechapreoferta: "2026-01-20",
  fechaoferta: "2026-02-01",
  fechadesestimada: "",
  fechaperdida: "",
  fechainiciocontrato: "2026-04-01",
  fechafincontrato: "2027-06-30",
  garantiameses: "12",
  fechaadjudicacion: "2026-03-01",
  fechafirmacontrato: "2026-03-15",
  fechacertificacion: "",
};
type Cuerpo = typeof BASE;

/** Los cuerpos de los dos lotes sin tocar (sin los códigos únicos de BASE, que son de IND). */
const SIN_UNICOS = { codexplargo: "", npedido: "", codproyecto: "", cods4h: "" };
const CUERPO_LOTE_A = {
  ...BASE,
  ...SIN_UNICOS,
  titulo: "Lote A",
  codexp: "",
  nemotecnico: "NEM-AM_L01",
  ordinal: "01",
};
const CUERPO_LOTE_B = {
  ...BASE,
  ...SIN_UNICOS,
  titulo: "Lote B",
  codexp: "LOTE/B",
  nemotecnico: "NEM-AM_L02",
  ordinal: "02",
};

const url = (id: number | string) => `/api/expedientes/${id}`;
const registrar = (
  id: number | string,
  cambios: Record<string, unknown> | null = {},
  headers: Record<string, string> = cookie,
) =>
  app.inject({
    method: "PUT",
    url: url(id),
    headers,
    payload: (cambios === null ? {} : { ...BASE, ...cambios }) as object,
  });

async function crearExpediente(
  id: number,
  columnas: Record<string, string | number | null>,
): Promise<void> {
  const nombres = Object.keys(columnas);
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, ${sql.join(
    nombres.map((n) => sql.id(n)),
  )})
    VALUES (${id}, ${sql.join(nombres.map((n) => columnas[n] ?? null))})`.execute(bd.db);
}

/** Las columnas de IND tal como las guarda el Access para BASE (estado, tipo y fin de garantía ya calculados). */
const COLUMNAS_IND = (): Record<string, string | number | null> => ({
  idexpedientepadre: null,
  ambito: BASE.ambito,
  aplicaestado: "Sí",
  agedysaplica: "No",
  agedysgenerico: null,
  hpsaplica: "No",
  codexp: BASE.codexp,
  codexplargo: BASE.codexplargo,
  importelicitacion: BASE.importelicitacion,
  importecontratacion: BASE.importecontratacion,
  titulo: BASE.titulo,
  objetocontrato: BASE.objetocontrato,
  idgradoclasificacion: 9301,
  nemotecnico: BASE.nemotecnico,
  ordinal: null,
  idorganocontratacion: 9301,
  idejercito: 9301,
  idoficinaprograma: 9301,
  idresponsablecalidad: null,
  idresponsableseguridad: null,
  cods4h: BASE.cods4h,
  npedido: BASE.npedido,
  codproyecto: BASE.codproyecto,
  codigoactividad: BASE.codigoactividad,
  accesosharepoint: null,
  observaciones: BASE.observaciones,
  postagedo: "Sí",
  aplicatareas4h: "No",
  fechainiciolicitacion: "2026-01-10",
  fechapreoferta: "2026-01-20",
  fechaoferta: "2026-02-01",
  fechainiciocontrato: "2026-04-01",
  fechafincontrato: "2027-06-30",
  garantiameses: "12",
  fechaadjudicacion: "2026-03-01",
  fechafirmacontrato: "2026-03-15",
  fechafingarantia: "2028-06-30",
  estado: "Ejecución",
  tipo: "Expediente individual",
  tipoinforme: "C",
  esam: "No",
  eslote: "No",
  esbasado: "No",
  esexpediente: "Sí",
  contratistaprincipal: "No",
  fechacreacion: "2025-01-01 08:00:00",
  idusuariocreacion: "1",
});

async function clasificadores() {
  const usuarios = await sql<{ id: number; email: string; lanzadera: number }>`
    SELECT id, email, id_lanzadera AS lanzadera FROM expedientes.usuarios
    WHERE email IN (${TRAMITADORA}, ${ADMIN1})`.execute(bd.db);
  for (const u of usuarios.rows) {
    const destino = u.email === TRAMITADORA ? TRAMITADORA1_ID : ADMIN1_ID;
    destino.id = u.id;
    destino.lanzadera = u.lanzadera;
  }
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  await clasificadores();
  const q = (s: ReturnType<typeof sql>) => s.execute(bd.db);
  await q(sql`INSERT INTO expedientes_legacy.tbgradosclasificacion (idgradoclasificacion, gradoclasificacion)
    VALUES (9301, 'Grado A'), (9302, 'Grado B')`);
  await q(sql`INSERT INTO expedientes_legacy.tborganoscontratacion (idorganocontratacion, organocontratacion)
    VALUES (9301, 'Órgano X'), (9302, 'Órgano Y')`);
  await q(sql`INSERT INTO expedientes_legacy.tbejercitos (idejercito, ejercito)
    VALUES (9301, 'Tierra'), (9302, 'Aire'), (9303, 'N/A')`);
  await q(sql`INSERT INTO expedientes_legacy.tboficinasprograma (idoficinaprograma, oficinaprograma)
    VALUES (9301, 'Oficina 1'), (9302, 'Oficina 2')`);
  await q(sql`INSERT INTO expedientes_legacy.tbresponsablesporrol (idresponsableporrol, idusuario, rol)
    VALUES (9301, ${TRAMITADORA1_ID.lanzadera}, 'Calidad'), (9302, ${ADMIN1_ID.lanzadera}, 'Seguridad')`);
  await q(
    sql`INSERT INTO expedientes_legacy.tbpecal (idpecal, pecal) VALUES (9301, 'PECAL 1'), (9302, 'N/A')`,
  );
});
afterAll(async () => {
  await bd.cerrar();
});

async function sembrarExpedientes() {
  const ids = [...IDS];
  for (const t of ["tbexpedientespecal", "tbexpedientesresponsables"]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)} WHERE idexpediente = ANY(${ids}::int[])`.execute(
      bd.db,
    );
  }
  await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${ids}::int[])`.execute(
    bd.db,
  );
  const idsUsuario = { idusuariocreacion: "1", fechacreacion: "2025-01-01 08:00:00" };
  await crearExpediente(AM, {
    titulo: "Acuerdo marco",
    codexp: "AM/9311",
    nemotecnico: "NEM-AM",
    esam: "Sí",
    eslote: "No",
    esbasado: "No",
    esexpediente: "No",
    aplicaestado: "Sí",
    agedysaplica: "No",
    ambito: "Defensa",
    hpsaplica: "No",
    tipo: "Acuerdo Marco",
    tipoinforme: "AM",
    ...idsUsuario,
  });
  const lote = (titulo: string, codexp: string | null, ordinal: string, nemotecnico: string) => ({
    idexpedientepadre: AM,
    titulo,
    codexp,
    nemotecnico,
    ordinal,
    esam: "No",
    eslote: "Sí",
    esbasado: "No",
    esexpediente: "No",
    aplicaestado: "Sí",
    agedysaplica: "No",
    ambito: "Defensa",
    hpsaplica: "No",
    tipo: "Lote",
    tipoinforme: "Lote",
    postagedo: "Sí",
    ...idsUsuario,
  });
  await crearExpediente(LOTE_A, lote("Lote A", null, "01", "NEM-AM_L01"));
  await crearExpediente(LOTE_B, lote("Lote B", "LOTE/B", "02", "NEM-AM_L02"));
  await crearExpediente(IND, COLUMNAS_IND());
  await crearExpediente(OTRO, {
    ...COLUMNAS_IND(),
    titulo: "Otro título",
    codexp: "EXP/OTRO",
    codexplargo: "LARGO-OTRO",
    npedido: "PED-OTRO",
    nemotecnico: "NEM-OTRO",
    codproyecto: "PROY-OTRO",
  });
  // Vencido: terminó el contrato y la garantía guardada es NULL con meses y fin de contrato rellenos.
  await crearExpediente(VENCIDO, {
    ...COLUMNAS_IND(),
    titulo: "Vencido",
    codexp: "EXP/VENCIDO",
    codexplargo: null,
    npedido: null,
    nemotecnico: null,
    codproyecto: null,
    fechainiciocontrato: "2026-01-01",
    fechafincontrato: "2026-06-30",
    fechaadjudicacion: "2026-01-01",
    fechafirmacontrato: "2026-01-02",
    garantiameses: "12",
    fechafingarantia: null,
    estado: "Cerrado",
  });
}

beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sembrarExpedientes();
  avisos = [];
  fallaElAviso = false;
  dpds = [];
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  const aviso: PuertoAvisoCambioE2E = {
    async avisar(solicitud) {
      const { rows } = await sql<{ titulo: string | null }>`SELECT titulo
        FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${solicitud.expediente}`.execute(
        bd.db,
      );
      avisos.push({ expediente: solicitud.expediente, tituloVisible: rows[0]?.titulo ?? null });
      if (fallaElAviso) throw new Error("E2E no responde");
    },
  };
  const dependencias: PuertoDependenciasExternas = {
    async de() {
      return { dpds, gestionesDeRiesgo: [], usuariosHps: [], noConformidades: [] };
    },
  };
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-14T10:00:00Z"),
    avisoCambioE2E: aviso,
    dependenciasExternas: dependencias,
  });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

type Fila = Record<string, string | number | null>;
async function fila(id: number): Promise<Fila> {
  const { rows } = await sql<{ f: Fila }>`SELECT to_jsonb(e) AS f
    FROM expedientes_legacy.tbexpedientes e WHERE idexpediente = ${id}`.execute(bd.db);
  return (rows[0] as { f: Fila }).f;
}
/** Todo lo que la operación puede tocar, para comprobar que un rechazo no cambia nada. */
async function instantanea() {
  const ids = [...IDS];
  const e = await sql`SELECT * FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${ids}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const u = await sql`SELECT * FROM expedientes_legacy.tbultimocambio ORDER BY id`.execute(bd.db);
  return JSON.stringify([e.rows, u.rows]);
}

async function rechaza(
  id: number,
  cambios: Record<string, unknown> | null,
  estado: number,
  mensaje: string | RegExp,
  headers?: Record<string, string>,
) {
  const antes = await instantanea();
  const res = await registrar(id, cambios, headers);
  expect(res.statusCode, res.body).toBe(estado);
  if (typeof mensaje === "string") expect(res.json().error).toBe(mensaje);
  else expect(res.json().error).toMatch(mensaje);
  expect(await instantanea()).toBe(antes);
  expect(avisos).toEqual([]);
}

const diferencias = (antes: Fila, despues: Fila): string[] =>
  Object.keys(despues)
    .filter((k) => JSON.stringify(antes[k]) !== JSON.stringify(despues[k]))
    .sort();

describe("Ningún cambio que guardar", () => {
  it("el cuerpo sin tocar responde 409 con el mensaje del legacy y no escribe nada", async () => {
    await rechaza(IND, {}, 409, "Ningún cambio que guardar");
  });

  it("una mayúscula distinta no es un cambio (Option Compare Database)", async () => {
    await rechaza(IND, { titulo: "EXPEDIENTE BASE" }, 409, "Ningún cambio que guardar");
  });
});

describe("guardar la cabecera", () => {
  it("escribe lo que cambia, recalcula y registra el último cambio de quien guarda", async () => {
    const antes = await fila(IND);
    const res = await registrar(IND, { titulo: "Título nuevo" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ estado: "Ejecución", avisos: [] });
    const despues = await fila(IND);
    expect(despues.titulo).toBe("Título nuevo");
    // Solo cambia el título y el último cambio (FechaCreacion ya estaba: ver ultimo-cambio.ts).
    expect(diferencias(antes, despues)).toEqual([
      "fechaultimocambio",
      "idusuarioultimocambio",
      "titulo",
    ]);
    expect(despues.idusuarioultimocambio).toBe(String(TRAMITADORA1_ID.lanzadera));
    expect(despues.fechaultimocambio).toBe("2026-12-14T11:00:00");
    const { rows } = await sql<{ expediente: number; usuario: number }>`
      SELECT idexpediente AS expediente, idusuariocambio AS usuario
      FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    expect(rows).toEqual([{ expediente: IND, usuario: TRAMITADORA1_ID.lanzadera }]);
  });

  it("guarda cada columna de General y de Fechas que el legacy escribe", async () => {
    const cambios = {
      ambito: "Fuera",
      aplicaestado: "Sí",
      codexp: "EXP/NUEVO",
      codexplargo: "LARGO-NUEVO",
      importelicitacion: 2000.25,
      importecontratacion: 1500,
      titulo: "Todo cambiado",
      objetocontrato: "Otro objeto",
      idgradoclasificacion: 9302,
      nemotecnico: "NEM-NUEVO",
      idorganocontratacion: 9302,
      idejercito: 9302,
      idoficinaprograma: 9302,
      cods4h: "S4H-NUEVO",
      npedido: "PED-NUEVO",
      codproyecto: "PROY-NUEVO",
      codigoactividad: "ACT-2",
      accesosharepoint: "https://ejemplo.invalid/x",
      observaciones: "Otras observaciones",
      postagedo: "No",
      aplicatareas4h: "Sí",
      fechainiciolicitacion: "2026-01-11",
      fechapreoferta: "2026-01-21",
      fechaoferta: "2026-02-02",
      fechainiciocontrato: "2026-04-02",
      fechafincontrato: "2027-07-31",
      garantiameses: "6",
      fechaadjudicacion: "2026-03-02",
      fechafirmacontrato: "2026-03-16",
    };
    const res = await registrar(IND, cambios);
    expect(res.statusCode, res.body).toBe(200);
    const f = await fila(IND);
    expect(f).toMatchObject({
      ambito: "Fuera",
      codexp: "EXP/NUEVO",
      codexplargo: "LARGO-NUEVO",
      importelicitacion: 2000.25,
      importecontratacion: 1500,
      titulo: "Todo cambiado",
      objetocontrato: "Otro objeto",
      idgradoclasificacion: 9302,
      nemotecnico: "NEM-NUEVO",
      idorganocontratacion: 9302,
      idejercito: 9302,
      idoficinaprograma: 9302,
      cods4h: "S4H-NUEVO",
      npedido: "PED-NUEVO",
      codproyecto: "PROY-NUEVO",
      codigoactividad: "ACT-2",
      accesosharepoint: "https://ejemplo.invalid/x",
      observaciones: "Otras observaciones",
      postagedo: "No",
      aplicatareas4h: "Sí",
      garantiameses: "6",
    });
    for (const [k, v] of Object.entries({
      fechainiciolicitacion: "2026-01-11",
      fechapreoferta: "2026-01-21",
      fechaoferta: "2026-02-02",
      fechainiciocontrato: "2026-04-02",
      fechafincontrato: "2027-07-31",
      fechaadjudicacion: "2026-03-02",
      fechafirmacontrato: "2026-03-16",
    })) {
      expect(String(f[k]).slice(0, 10), k).toBe(v);
    }
    // 31-jul-2027 + 6 meses = 31-ene-2028.
    expect(String(f.fechafingarantia).slice(0, 10)).toBe("2028-01-31");
  });

  it("no toca lo que la cabecera no edita (padre, tipos, contratista principal, E2E, hashes)", async () => {
    const antes = await fila(LOTE_B);
    const res = await registrar(LOTE_B, {
      ...BASE,
      titulo: "Lote B renombrado",
      codexp: "LOTE/B",
      codexplargo: "",
      nemotecnico: "NEM-AM_L02",
      ordinal: "02",
      idgradoclasificacion: null,
      idorganocontratacion: null,
      idejercito: null,
      idoficinaprograma: null,
      cods4h: "",
      npedido: "",
      codproyecto: "",
      codigoactividad: "",
      observaciones: "",
      objetocontrato: "",
      importelicitacion: null,
      importecontratacion: null,
      fechainiciolicitacion: "",
      fechapreoferta: "",
      fechaoferta: "",
      fechainiciocontrato: "",
      fechafincontrato: "",
      garantiameses: "",
      fechaadjudicacion: "",
      fechafirmacontrato: "",
    });
    expect(res.statusCode, res.body).toBe(200);
    const despues = await fila(LOTE_B);
    for (const k of [
      "idexpedientepadre",
      "esam",
      "eslote",
      "esbasado",
      "esexpediente",
      "ordinale2e",
      "hashactual",
      "hashultimaexportacion",
      "adjudicado",
      "idestado",
      "fechacreacion",
    ]) {
      expect(despues[k], k).toEqual(antes[k]);
    }
  });

  it("un valor vacío se guarda como NULL, no como cadena vacía", async () => {
    const res = await registrar(IND, {
      objetocontrato: "",
      observaciones: "",
      codexplargo: "",
      cods4h: "",
      npedido: "",
      codproyecto: "",
      codigoactividad: "",
      accesosharepoint: "",
      nemotecnico: "",
      importelicitacion: null,
      importecontratacion: null,
      idgradoclasificacion: null,
      idorganocontratacion: null,
      idejercito: null,
      idoficinaprograma: null,
      fechainiciolicitacion: "",
      fechapreoferta: "",
      fechaoferta: "",
    });
    expect(res.statusCode, res.body).toBe(200);
    const f = await fila(IND);
    for (const k of [
      "objetocontrato",
      "observaciones",
      "codexplargo",
      "cods4h",
      "npedido",
      "codproyecto",
      "codigoactividad",
      "accesosharepoint",
      "nemotecnico",
      "importelicitacion",
      "importecontratacion",
      "idgradoclasificacion",
      "idorganocontratacion",
      "idejercito",
      "idoficinaprograma",
      "fechainiciolicitacion",
      "fechapreoferta",
      "fechaoferta",
    ]) {
      expect(f[k], k).toBeNull();
    }
  });

  it("AplicaTareaS4H vacío no se escribe (el legacy solo lo guarda si tiene valor)", async () => {
    const res = await registrar(IND, { titulo: "Otro", aplicatareas4h: "" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(IND)).aplicatareas4h).toBe("No");
  });

  it("conserva la hora de una fecha que no se cambia", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET fechaoferta = '2026-02-01 10:30:00'
      WHERE idexpediente = ${IND}`.execute(bd.db);
    const res = await registrar(IND, { titulo: "Con hora" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(IND)).fechaoferta).toBe("2026-02-01T10:30:00");
  });

  it("las tres opciones de AGEDYS se guardan como el legacy (No / Sí normal / Sí genérico)", async () => {
    for (const [agedys, aplica, generico] of [
      ["normal", "Sí", "No"],
      ["generico", "Sí", "Sí"],
      ["no", "No", null],
    ] as const) {
      const res = await registrar(IND, { agedys });
      expect(res.statusCode, res.body).toBe(200);
      expect(await fila(IND), agedys).toMatchObject({
        agedysaplica: aplica,
        agedysgenerico: generico,
      });
    }
  });
});

describe("recálculos que guarda Registrar", () => {
  it("ESTADO se guarda con el título de ColEstadosTitulo", async () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ fechaperdida: "2026-11-01" }, "Perdido"],
      [{ fechadesestimada: "2026-11-01" }, "Desestimado"],
      [{ aplicaestado: "No" }, "NoAPlica"],
      [
        {
          fechaadjudicacion: "",
          fechainiciocontrato: "",
          fechafincontrato: "",
          fechafirmacontrato: "",
        },
        "Oferta",
      ],
      [
        {
          fechaadjudicacion: "",
          fechainiciocontrato: "",
          fechafincontrato: "",
          fechafirmacontrato: "",
          fechaoferta: "",
        },
        "PreOferta",
      ],
      [{ fechainiciocontrato: "", fechafincontrato: "", fechafirmacontrato: "" }, "Adjudicada"],
    ];
    for (const [cambios, estado] of casos) {
      await sembrarExpedientes();
      const res = await registrar(IND, cambios);
      expect(res.statusCode, `${estado}: ${res.body}`).toBe(200);
      expect((await fila(IND)).estado, estado).toBe(estado);
      expect(res.json().estado).toBe(estado);
    }
  });

  it("el estado de un contrato terminado usa la garantía recalculada si cambia un dato que la afecta", async () => {
    const res = await registrar(VENCIDO, { ...vencido(), garantiameses: "6" });
    expect(res.statusCode, res.body).toBe(200);
    const f = await fila(VENCIDO);
    // 30-jun-2026 + 6 meses = 30-dic-2026; hoy es 14-dic-2026: «Garantía».
    expect(String(f.fechafingarantia).slice(0, 10)).toBe("2026-12-30");
    expect(f.estado).toBe("Garantía");
  });

  it("con la garantía vacía y el contrato terminado, el legacy falla al calcular el estado y no guarda", async () => {
    await rechaza(
      VENCIDO,
      { ...vencido(), titulo: "Vencido renombrado" },
      409,
      "El método GetESTADOCalculado ha devuelto el p_Error: \nNo coinciden los tipos",
    );
  });

  it("FechaFinGarantia: meses desde la recepción, o desde el fin de contrato; NULL si falta algo", async () => {
    let res = await registrar(IND, { fechacertificacion: "2027-01-31", garantiameses: "1" });
    expect(res.statusCode, res.body).toBe(200);
    expect(String((await fila(IND)).fechafingarantia).slice(0, 10)).toBe("2027-02-28");

    res = await registrar(IND, { garantiameses: "6", fechacertificacion: "" });
    expect(res.statusCode, res.body).toBe(200);
    expect(String((await fila(IND)).fechafingarantia).slice(0, 10)).toBe("2027-12-30");

    res = await registrar(IND, { aplicaestado: "No", garantiameses: "" });
    expect(res.statusCode, res.body).toBe(200);
    const f = await fila(IND);
    expect(f.fechafingarantia).toBeNull();
    expect(f.garantiameses).toBeNull();
  });

  it("Tipo y TipoInforme se recalculan desde las banderas", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET tipo = 'Tipo antiguo', tipoinforme = 'Z'
      WHERE idexpediente IN (${IND}, ${LOTE_B})`.execute(bd.db);
    expect((await registrar(IND, { titulo: "T1" })).statusCode).toBe(200);
    expect(await fila(IND)).toMatchObject({ tipo: "Expediente individual", tipoinforme: "C" });
    expect((await registrar(LOTE_B, { ...CUERPO_LOTE_B, titulo: "Lote B nuevo" })).statusCode).toBe(
      200,
    );
    expect(await fila(LOTE_B)).toMatchObject({ tipo: "Lote", tipoinforme: "Lote" });
  });

  it("HPSAplica no se elige: queda lo guardado, Sí en el ámbito HPS y No si no había valor", async () => {
    // Elegirlo sin más no es un cambio; con otro cambio, se guarda este y HPSAplica no se mueve.
    await rechaza(IND, { hpsaplica: "Sí" }, 409, "Ningún cambio que guardar");
    expect((await registrar(IND, { titulo: "T1", hpsaplica: "Sí" })).statusCode).toBe(200);
    expect(await fila(IND)).toMatchObject({ titulo: "T1", hpsaplica: "No" });
    // El ámbito HPS lo pone a Sí, y al salir de él se queda en Sí.
    expect((await registrar(IND, { ambito: "HPS", hpsaplica: "No" })).statusCode).toBe(200);
    expect((await fila(IND)).hpsaplica).toBe("Sí");
    expect((await registrar(IND, { ambito: "Defensa", hpsaplica: "No" })).statusCode).toBe(200);
    expect(await fila(IND)).toMatchObject({ ambito: "Defensa", hpsaplica: "Sí" });
    await sql`UPDATE expedientes_legacy.tbexpedientes SET hpsaplica = NULL
      WHERE idexpediente = ${IND}`.execute(bd.db);
    expect((await registrar(IND, { titulo: "T2", hpsaplica: "Sí" })).statusCode).toBe(200);
    expect((await fila(IND)).hpsaplica).toBe("No");
  });

  it("el ordinal numérico se guarda con dos cifras", async () => {
    const res = await registrar(LOTE_B, { ...CUERPO_LOTE_B, ordinal: "5" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(LOTE_B)).ordinal).toBe("05");
  });

  it("POSTAGEDO distinto de Sí/No se guarda como Sí", async () => {
    expect((await registrar(IND, { postagedo: "" })).statusCode).toBe(200);
    expect((await fila(IND)).postagedo).toBe("Sí");
  });
});

/** El cuerpo de VENCIDO sin tocar. */
function vencido(): Cuerpo {
  return {
    ...BASE,
    titulo: "Vencido",
    codexp: "EXP/VENCIDO",
    codexplargo: "",
    npedido: "",
    nemotecnico: "",
    codproyecto: "",
    fechainiciocontrato: "2026-01-01",
    fechafincontrato: "2026-06-30",
    fechaadjudicacion: "2026-01-01",
    fechafirmacontrato: "2026-01-02",
  };
}

describe("MotivoNoOK: lo que necesita la base de datos", () => {
  const campos = [
    ["titulo", "Otro título", "El Título"],
    ["codexp", "EXP/OTRO", "El Código corto"],
    ["codexplargo", "LARGO-OTRO", "El Código Largo"],
    ["npedido", "PED-OTRO", "El NPedido"],
    ["nemotecnico", "NEM-OTRO", "El Nemotécnico"],
    ["codproyecto", "PROY-OTRO", "El Código de Proyecto"],
  ] as const;

  for (const [campo, valor, texto] of campos) {
    it(`${campo} repetido de otro expediente: rechaza (sin distinguir mayúsculas) y no cambia nada`, async () => {
      await rechaza(
        IND,
        { [campo]: valor.toLowerCase() },
        409,
        `${texto} ya existe en el Expediente ID: ${OTRO}`,
      );
    });

    it(`${campo} que no cambia no se comprueba aunque ya estuviera repetido en el legacy`, async () => {
      await sql`UPDATE expedientes_legacy.tbexpedientes SET ${sql.id(campo)} = ${valor}
        WHERE idexpediente = ${IND}`.execute(bd.db);
      const res = await registrar(IND, { [campo]: valor, observaciones: "Cambio cualquiera" });
      expect(res.statusCode, res.body).toBe(200);
    });
  }

  it("un título con comilla simple se comprueba sin romper la consulta", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET titulo = ${"L'Oréal, S.A."}
      WHERE idexpediente = ${OTRO}`.execute(bd.db);
    await rechaza(
      IND,
      { titulo: "L'Oréal, S.A." },
      409,
      `El Título ya existe en el Expediente ID: ${OTRO}`,
    );
    const res = await registrar(IND, { titulo: "D'Artagnan" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(IND)).titulo).toBe("D'Artagnan");
  });

  it("con varios coincidentes da el de menor id (el legacy toma el primero)", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET npedido = 'REP' WHERE idexpediente IN (${OTRO}, ${VENCIDO})`.execute(
      bd.db,
    );
    await rechaza(
      IND,
      { npedido: "rep" },
      409,
      `El NPedido ya existe en el Expediente ID: ${OTRO}`,
    );
  });

  it("no se puede quitar AGEDYS si hay DPDs vinculados; sin DPDs sí", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET agedysaplica = 'Sí', agedysgenerico = 'No'
      WHERE idexpediente = ${IND}`.execute(bd.db);
    dpds = ["DPD-1"];
    await rechaza(
      IND,
      { agedys: "no" },
      409,
      "No se puede quitar AGEDYS: ya tiene DPDs vinculados.",
    );
    dpds = [];
    const res = await registrar(IND, { agedys: "no" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(IND)).agedysaplica).toBe("No");
  });

  it("un expediente adjudicado con PECAL exige un responsable de calidad guardado; N/A no es PECAL", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
      VALUES (${IND}, 9301)`.execute(bd.db);
    await rechaza(
      IND,
      { observaciones: "x" },
      409,
      "Expediente adjudicado con PECAL requiere un Responsable de Calidad",
    );
    const guardar = (calidad: number | null) =>
      sql`UPDATE expedientes_legacy.tbexpedientes SET idresponsablecalidad = ${calidad}
        WHERE idexpediente = ${IND}`.execute(bd.db);
    await guardar(TRAMITADORA1_ID.lanzadera);
    expect((await registrar(IND, { observaciones: "x" })).statusCode).toBe(200);
    expect((await fila(IND)).idresponsablecalidad).toBe(TRAMITADORA1_ID.lanzadera);
    await guardar(null);
    await sql`DELETE FROM expedientes_legacy.tbexpedientespecal WHERE idexpediente = ${IND}`.execute(
      bd.db,
    );
    await sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
      VALUES (${IND}, 9302)`.execute(bd.db);
    expect((await registrar(IND, { observaciones: "y" })).statusCode).toBe(200);
  });

  it("con PECAL pero sin adjudicar no exige responsable de calidad", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
      VALUES (${IND}, 9301)`.execute(bd.db);
    const res = await registrar(IND, {
      observaciones: "x",
      fechaadjudicacion: "",
      fechainiciocontrato: "",
      fechafincontrato: "",
      fechafirmacontrato: "",
    });
    expect(res.statusCode, res.body).toBe(200);
  });

  const reglas: [string, Record<string, unknown>, string][] = [
    ["título vacío", { titulo: "" }, "El título del expediente es obligatorio"],
    ["APLICAESTADO vacío", { aplicaestado: "" }, "APLICAESTADO se ha de rellenar"],
    ["AGEDYS sin indicar", { agedys: null }, "Se ha de indicar si aplica a AGEDYS"],
    ["ámbito vacío", { ambito: "" }, "Se ha de indicar un ámbito (Defensa, Fuera o HPS)"],
    [
      "código vacío en un individual",
      { codexp: "" },
      "El código de Expediente es obligatorio (salvo para Lotes)",
    ],
    ["ordinal no numérico", { ordinal: "abc" }, "El ordinal ha de ser un valor numérico"],
    [
      "fechas irregulares",
      { fechafincontrato: "" },
      "Fecha inicio contrato rellena y no lo está Fecha Fin contrato",
    ],
  ];
  for (const [nombre, cambios, mensaje] of reglas) {
    it(`${nombre}: «${mensaje}»`, async () => {
      await rechaza(IND, cambios, 409, mensaje);
    });
  }

  it("las fechas irregulares no se validan si APLICAESTADO es No", async () => {
    const res = await registrar(IND, { aplicaestado: "No", fechafincontrato: "" });
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("el aviso del ordinal repetido (no bloquea)", () => {
  const lote = (ordinal: string) => ({ ...CUERPO_LOTE_A, ordinal });

  it("guarda y avisa con el código, el nemotécnico o el título del otro expediente", async () => {
    let res = await registrar(LOTE_A, lote("02"));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().avisos).toEqual(["El número ya ha sido usado para el Expediente : LOTE/B"]);
    expect((await fila(LOTE_A)).ordinal).toBe("02");

    await sql`UPDATE expedientes_legacy.tbexpedientes SET codexp = NULL WHERE idexpediente = ${LOTE_B}`.execute(
      bd.db,
    );
    res = await registrar(LOTE_A, lote("03"));
    expect(res.statusCode).toBe(200);
    res = await registrar(LOTE_A, lote("02"));
    expect(res.json().avisos).toEqual([
      "El número ya ha sido usado para el Expediente : NEM-AM_L02",
    ]);

    await sql`UPDATE expedientes_legacy.tbexpedientes SET nemotecnico = NULL WHERE idexpediente = ${LOTE_B}`.execute(
      bd.db,
    );
    res = await registrar(LOTE_A, lote("03"));
    res = await registrar(LOTE_A, lote("02"));
    expect(res.json().avisos).toEqual(["El número ya ha sido usado para el Expediente : Lote B"]);
  });

  it("no avisa si el ordinal no cambia ni si está libre", async () => {
    let res = await registrar(LOTE_A, { ...lote("01"), observaciones: "algo" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().avisos).toEqual([]);
    res = await registrar(LOTE_A, lote("07"));
    expect(res.json().avisos).toEqual([]);
  });

  it("EXP-080: un número vacío se guarda como NULL sin aviso, y vaciar un «x» heredado del Access lo deja en NULL", async () => {
    let res = await registrar(LOTE_A, lote(""));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().avisos).toEqual([]);
    expect((await fila(LOTE_A)).ordinal).toBeNull();

    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinal = 'x' WHERE idexpediente = ${LOTE_A}`.execute(
      bd.db,
    );
    res = await registrar(LOTE_A, lote(""));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().avisos).toEqual([]);
    expect((await fila(LOTE_A)).ordinal).toBeNull();
  });

  it("EXP-080: un número no numérico se rechaza sin escribir nada", async () => {
    await rechaza(LOTE_A, lote("abc"), 409, "El ordinal ha de ser un valor numérico");
    expect((await fila(LOTE_A)).ordinal).toBe("01");
  });

  it("EXP-080: una persona técnica no cambia el número ni recibe aviso", async () => {
    await rechaza(
      LOTE_A,
      lote("02"),
      403,
      /Solo las personas tramitadoras/,
      await sesionDe(app, CONSULTA),
    );
    expect((await fila(LOTE_A)).ordinal).toBe("01");
  });
});

describe("el aviso a E2E tras confirmar", () => {
  it("se avisa una vez, con los datos ya confirmados", async () => {
    const res = await registrar(IND, { titulo: "Avisado" });
    expect(res.statusCode, res.body).toBe(200);
    expect(avisos).toEqual([{ expediente: IND, tituloVisible: "Avisado" }]);
  });

  it("si el aviso falla, el guardado se mantiene, no es fatal y se registra el último cambio", async () => {
    fallaElAviso = true;
    const res = await registrar(IND, { titulo: "Aviso fallido" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(IND)).titulo).toBe("Aviso fallido");
    expect(avisos).toHaveLength(1);
    const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    expect(rows).toHaveLength(1);
  });

  it("no se avisa si no había cambios ni si se rechaza", async () => {
    await registrar(IND, {});
    await registrar(IND, { titulo: "" });
    expect(avisos).toEqual([]);
  });

  it("con el aviso real, un expediente sin enlazar no encola nada ni escribe hashes", async () => {
    const real = await buildApp({
      commit: "test",
      db: bd.db,
      sessionSecret: SESSION_SECRET,
      ahora: () => new Date("2026-12-14T10:00:00Z"),
    });
    try {
      const antes = await sql`SELECT hashactual, hashultimaexportacion
        FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${IND}`.execute(bd.db);
      const res = await real.inject({
        method: "PUT",
        url: url(IND),
        headers: await sesionDe(real, TRAMITADORA),
        payload: { ...BASE, titulo: "Con el aviso real" },
      });
      expect(res.statusCode, res.body).toBe(200);
      const despues = await sql`SELECT hashactual, hashultimaexportacion
        FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${IND}`.execute(bd.db);
      expect(despues.rows).toEqual(antes.rows);
      const cola = await sql`SELECT 1 FROM expedientes_legacy.tbe2ecola`.execute(bd.db);
      expect(cola.rows).toHaveLength(0);
    } finally {
      await real.close();
    }
  });
});

describe("permisos y suplantación", () => {
  it("sin sesión: 401", async () => {
    const res = await app.inject({
      method: "PUT",
      url: url(IND),
      headers: { "sec-fetch-site": "same-origin" },
      payload: BASE,
    });
    expect(res.statusCode).toBe(401);
  });

  it("un perfil Consulta (permiso Técnico) recibe 403 y no cambia nada", async () => {
    await rechaza(
      IND,
      { titulo: "No" },
      403,
      /Solo las personas tramitadoras/,
      await sesionDe(app, CONSULTA),
    );
  });

  it("una cuenta con perfil Responsable (permiso Tramitador) también puede", async () => {
    const res = await registrar(IND, { titulo: "Administradora 01" }, await sesionDe(app, ADMIN1));
    expect(res.statusCode, res.body).toBe(200);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const headers = await sesionDe(app, ADMIN1);
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: TRAMITADORA1_ID.id, motivo: "Revisar una ficha", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers,
        payload: { motivo: "Corregir una ficha" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return headers;
  }

  it("«Ver como» no escribe: 403 de solo lectura y no cambia nada", async () => {
    await rechaza(IND, { titulo: "No" }, 403, /^Solo lectura/, await suplantar("ver"));
  });

  it("«Actuar como» sin confirmar da 428; confirmando, escribe y registra al sujeto", async () => {
    const headers = await suplantar("actuar");
    await rechaza(IND, { titulo: "No" }, 428, /./, headers);
    const res = await registrar(IND, { titulo: "Sí" }, { ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode, res.body).toBe(200);
    const { rows } = await sql<{ usuario: number }>`
      SELECT idusuariocambio AS usuario FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    expect(rows).toEqual([{ usuario: TRAMITADORA1_ID.lanzadera }]);
    expect((await fila(IND)).idusuarioultimocambio).toBe(String(TRAMITADORA1_ID.lanzadera));
  });

  it("sin id de Lanzadera guarda igual y deja constancia sin registrar el último cambio", async () => {
    await sql`UPDATE expedientes.usuarios SET id_lanzadera = NULL WHERE id = ${TRAMITADORA1_ID.id}`.execute(
      bd.db,
    );
    try {
      const res = await registrar(
        IND,
        { titulo: "Sin lanzadera" },
        await sesionDe(app, TRAMITADORA),
      );
      expect(res.statusCode, res.body).toBe(200);
      expect(
        (await sql`SELECT 1 FROM expedientes_legacy.tbultimocambio`.execute(bd.db)).rows,
      ).toHaveLength(0);
      expect((await fila(IND)).titulo).toBe("Sin lanzadera");
    } finally {
      await sql`UPDATE expedientes.usuarios SET id_lanzadera = ${TRAMITADORA1_ID.lanzadera} WHERE id = ${TRAMITADORA1_ID.id}`.execute(
        bd.db,
      );
    }
  });
});

describe("el cuerpo es una frontera de confianza", () => {
  it("un identificador no numérico o fuera de rango: 400", async () => {
    for (const id of ["abc", "-1", "99999999999"]) {
      const res = await registrar(id, {});
      expect(res.statusCode, id).toBe(400);
    }
  });

  it("un expediente que no existe: 404", async () => {
    const res = await registrar(999_999, {});
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("Expediente no encontrado.");
  });

  const malos: [string, Record<string, unknown> | null][] = [
    ["cuerpo vacío", null],
    ["fecha imposible", { fechaoferta: "2026-02-30" }],
    ["fecha con otra forma", { fechaoferta: "01/02/2026" }],
    ["importe no numérico", { importelicitacion: "mucho" }],
    ["importe fuera de rango", { importelicitacion: 1e16 }],
    ["AGEDYS desconocido", { agedys: "quizá" }],
    ["texto demasiado largo", { codexp: "x".repeat(256) }],
    ["ámbito más largo que la columna", { ambito: "x".repeat(11) }],
    ["bandera con otro valor", { hpsaplica: "Quizá" }],
    ["id no entero", { idejercito: 1.5 }],
  ];
  for (const [nombre, cambios] of malos) {
    it(`${nombre}: 400 y no cambia nada`, async () => {
      await rechaza(IND, cambios, 400, /^Parámetros no válidos: /);
    });
  }

  it("clave desconocida: 400, avisa de que la pantalla está desactualizada y no cambia nada", async () => {
    await rechaza(
      IND,
      { fechafingarantia: "2030-01-01" },
      400,
      /^Esta pantalla está desactualizada/,
    );
  });

  it("un id de catálogo que no existe: 400 y no cambia nada", async () => {
    for (const campo of [
      "idgradoclasificacion",
      "idorganocontratacion",
      "idejercito",
      "idoficinaprograma",
    ] as const) {
      await rechaza(IND, { [campo]: 5_000_000 }, 400, `Parámetros no válidos: ${campo}.`);
    }
  });

  it("los campos retirados de responsables: 400 y no cambia nada; guardar otro dato conserva los guardados", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes
      SET idresponsablecalidad = ${ADMIN1_ID.lanzadera}, idresponsableseguridad = 0
      WHERE idexpediente = ${IND}`.execute(bd.db);
    for (const campo of ["idresponsablecalidad", "idresponsableseguridad"]) {
      for (const valor of [null, 0, TRAMITADORA1_ID.lanzadera]) {
        await rechaza(
          IND,
          { observaciones: "x", [campo]: valor },
          400,
          "Esta pantalla está desactualizada y no se ha guardado nada. Recargue la página y vuelva a introducir los cambios.",
        );
      }
    }
    // Ni siquiera el que no tiene el rol o el «N/A» (0) guardado cambian: la cabecera no los escribe.
    await rechaza(IND, {}, 409, "Ningún cambio que guardar");
    expect((await registrar(IND, { observaciones: "x" })).statusCode).toBe(200);
    expect(await fila(IND)).toMatchObject({
      observaciones: "x",
      idresponsablecalidad: ADMIN1_ID.lanzadera,
      idresponsableseguridad: 0,
    });
  });

  it("un id de catálogo que ya no existe, si no cambia, no impide guardar otro cambio", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET idejercito = 777777 WHERE idexpediente = ${IND}`.execute(
      bd.db,
    );
    const res = await registrar(IND, { idejercito: 777777, observaciones: "x" });
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("GET /api/expedientes/:id/edicion: lo que necesita el modo de edición", () => {
  const get = (id: number | string, headers: Record<string, string> = cookie) =>
    app.inject({ method: "GET", url: `${url(id)}/edicion`, headers });

  it("trae los combos, las banderas, el padre y el enlace E2E", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET idresponsablecalidad = ${ADMIN1_ID.lanzadera}
      WHERE idexpediente = ${LOTE_A}`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbe2eenlaces (idexpediente, idusuarioalta, fechaalta, fechabaja, ordinale2e)
      VALUES (${LOTE_A}, 1, '2026-01-01', NULL, 41)`.execute(bd.db);
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 41 WHERE idexpediente = ${LOTE_A}`.execute(
      bd.db,
    );
    const res = await get(LOTE_A);
    expect(res.statusCode, res.body).toBe(200);
    const cuerpo = res.json();
    expect(cuerpo.grados).toEqual([
      { id: 9301, nombre: "Grado A" },
      { id: 9302, nombre: "Grado B" },
    ]);
    expect(cuerpo.organos).toEqual([
      { id: 9301, nombre: "Órgano X" },
      { id: 9302, nombre: "Órgano Y" },
    ]);
    expect(cuerpo.ejercitos.map((e: { nombre: string }) => e.nombre)).toEqual([
      "Aire",
      "N/A",
      "Tierra",
    ]);
    expect(cuerpo.oficinas).toHaveLength(2);
    // Calidad: quienes tienen el rol y, aunque no lo tenga, el responsable actual.
    expect(cuerpo.calidad.map((r: { id: number }) => r.id).sort()).toEqual(
      [TRAMITADORA1_ID.lanzadera, ADMIN1_ID.lanzadera].sort(),
    );
    expect(cuerpo.seguridad.map((r: { id: number }) => r.id)).toEqual([ADMIN1_ID.lanzadera]);
    expect(cuerpo.banderas).toEqual({
      esam: "No",
      eslote: "Sí",
      esbasado: "No",
      esexpediente: "No",
    });
    expect(cuerpo.padre).toEqual({ esam: "Sí", eslote: "No", nemotecnico: "NEM-AM" });
    expect(cuerpo.enlazadoE2E).toBe(true);
    expect(cuerpo.ordinalE2E).toBe(41);
  });

  it("sin padre ni enlace: padre null y E2E sin enlace, aunque quede un ordinal residual", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 5 WHERE idexpediente = ${IND}`.execute(
      bd.db,
    );
    const cuerpo = (await get(IND)).json();
    expect(cuerpo.padre).toBeNull();
    expect(cuerpo.enlazadoE2E).toBe(false);
    expect(cuerpo.ordinalE2E).toBeNull();
  });

  it("solo para quien puede editar; un expediente inexistente da 404 y uno mal escrito 400", async () => {
    expect((await get(IND, await sesionDe(app, CONSULTA))).statusCode).toBe(403);
    expect((await get(999_999)).statusCode).toBe(404);
    expect((await get("abc")).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: `${url(IND)}/edicion` })).statusCode).toBe(401);
  });
});

describe("lo que ya existía sigue igual", () => {
  it("GET /api/expedientes/:id devuelve la ficha con los nuevos valores tras guardar", async () => {
    expect(
      (await registrar(IND, { titulo: "Visible en la ficha", fechaperdida: "2026-11-01" }))
        .statusCode,
    ).toBe(200);
    const res = await app.inject({ method: "GET", url: url(IND), headers: cookie });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ titulo: "Visible en la ficha", estado: "Perdido" });
  });
});

/** Huella de todo lo que Registrar puede tocar (md5 del JSON de las dos tablas). */
async function huella(): Promise<string> {
  const { rows } = await sql<{ h: string }>`SELECT md5(
      coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY idexpediente) FROM expedientes_legacy.tbexpedientes e)::text, '') ||
      coalesce((SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM expedientes_legacy.tbultimocambio u)::text, '')) AS h`.execute(
    bd.db,
  );
  return (rows[0] as { h: string }).h;
}

describe("sondas del verificador independiente", () => {
  async function sinEfecto(
    id: number,
    cambios: Record<string, unknown> | null,
    estado: number,
    mensaje: string | RegExp,
  ) {
    const antes = await huella();
    const res = await registrar(id, cambios);
    expect(res.statusCode, res.body).toBe(estado);
    if (typeof mensaje === "string") expect(res.json().error).toBe(mensaje);
    else expect(res.json().error).toMatch(mensaje);
    expect(await huella()).toBe(antes);
  }

  it("P1: cada validación rechaza con su mensaje literal y no cambia nada", async () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ titulo: "" }, "El título del expediente es obligatorio"],
      [{ aplicaestado: "" }, "APLICAESTADO se ha de rellenar"],
      [{ agedys: null }, "Se ha de indicar si aplica a AGEDYS"],
      [{ ambito: "" }, "Se ha de indicar un ámbito (Defensa, Fuera o HPS)"],
      [{ ordinal: "abc" }, "El ordinal ha de ser un valor numérico"],
      [{ codexp: "" }, "El código de Expediente es obligatorio (salvo para Lotes)"],
      [{}, "Ningún cambio que guardar"],
    ];
    for (const [cambios, mensaje] of casos) await sinEfecto(IND, cambios, 409, mensaje);
  });

  it("P2: el ámbito se guarda tal cual y HPS se reconoce sin distinguir mayúsculas", async () => {
    let res = await registrar(IND, { ambito: "OTRO" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(IND)).ambito).toBe("OTRO");
    res = await registrar(IND, { ambito: "hps", hpsaplica: "No" });
    expect(res.statusCode, res.body).toBe(200);
    const f = await fila(IND);
    expect([f.ambito, f.hpsaplica]).toEqual(["hps", "Sí"]);
  });

  it("P3: un ordinal escrito sin cero avisa del hermano que lo tiene con dos cifras", async () => {
    const res = await registrar(LOTE_A, { ...CUERPO_LOTE_A, ordinal: "2" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().avisos).toEqual(["El número ya ha sido usado para el Expediente : LOTE/B"]);
    expect((await fila(LOTE_A)).ordinal).toBe("02");
  });

  it("P4: el título de otro expediente en mayúsculas se rechaza", async () => {
    await sinEfecto(
      IND,
      { titulo: "OTRO TÍTULO" },
      409,
      `El Título ya existe en el Expediente ID: ${OTRO}`,
    );
  });

  it("P5: una fecha imposible y una clave desconocida dan 400 sin cambiar nada", async () => {
    await sinEfecto(IND, { fechaoferta: "2026-02-30" }, 400, /^Parámetros no válidos: /);
    await sinEfecto(IND, { clave_desconocida: 1 }, 400, /^Esta pantalla está desactualizada/);
  });
});

describe("ContratistaPrincipal: la única columna que Registrar no pasa a NULL (ExpedienteOperaciones.cls:402-406)", () => {
  it.each([
    [null, ""],
    ["", ""],
    ["Sí", "Sí"],
    ["No", "No"],
  ])("guardado %j → %j", async (antes, despues) => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET contratistaprincipal = ${antes}
      WHERE idexpediente = ${IND}`.execute(bd.db);
    const res = await registrar(IND, { titulo: "Contratista" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(IND)).contratistaprincipal).toBe(despues);
  });

  it("una columna de texto que sí va a NULL no se vuelve cadena vacía", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET contratistaprincipal = NULL, codexplargo = 'X'
      WHERE idexpediente = ${IND}`.execute(bd.db);
    expect((await registrar(IND, { codexplargo: "" })).statusCode).toBe(200);
    const f = await fila(IND);
    expect(f.codexplargo).toBeNull();
    expect(f.contratistaprincipal).toBe("");
  });

  it("un rechazo no convierte el NULL en cadena vacía", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET contratistaprincipal = NULL
      WHERE idexpediente = ${IND}`.execute(bd.db);
    await rechaza(IND, { titulo: "" }, 409, "El título del expediente es obligatorio");
    expect((await fila(IND)).contratistaprincipal).toBeNull();
  });
});

describe("recorte de espacios como un cuadro de texto de Access (L-T10)", () => {
  it("un título solo de espacios se rechaza como vacío: 409 con el mensaje literal y no cambia nada", async () => {
    await rechaza(IND, { titulo: "   " }, 409, "El título del expediente es obligatorio");
  });

  it("un código de expediente solo de espacios se rechaza como vacío", async () => {
    await rechaza(
      IND,
      { codexp: "  " },
      409,
      "El código de Expediente es obligatorio (salvo para Lotes)",
    );
  });

  it("guarda los textos sin los espacios del principio y del final", async () => {
    const res = await registrar(IND, {
      titulo: "  Título nuevo  ",
      codexp: " EXP/9314-B ",
      observaciones: "  con espacios  ",
      garantiameses: " 12 ",
    });
    expect(res.statusCode, res.body).toBe(200);
    const f = await fila(IND);
    expect(f.titulo).toBe("Título nuevo");
    expect(f.codexp).toBe("EXP/9314-B");
    expect(f.observaciones).toBe("con espacios");
    expect(f.garantiameses).toBe("12");
  });

  it("un texto opcional solo de espacios se guarda como NULL, nunca como cadena vacía", async () => {
    const res = await registrar(IND, {
      objetocontrato: "   ",
      observaciones: " ",
      codexplargo: "  ",
      cods4h: " ",
      npedido: " ",
      codproyecto: " ",
      codigoactividad: " ",
      accesosharepoint: "   ",
      nemotecnico: " ",
    });
    expect(res.statusCode, res.body).toBe(200);
    const f = await fila(IND);
    for (const k of [
      "objetocontrato",
      "observaciones",
      "codexplargo",
      "cods4h",
      "npedido",
      "codproyecto",
      "codigoactividad",
      "accesosharepoint",
      "nemotecnico",
    ]) {
      expect(f[k], k).toBeNull();
    }
  });

  it("los saltos de línea se guardan como CR+LF, sin duplicarlos; lo que no se toca queda como estaba", async () => {
    const texto = { objetocontrato: "a\nb\r\nc\rd", observaciones: "uno\r\n\r\ndos" };
    expect((await registrar(IND, texto)).statusCode).toBe(200);
    expect(await fila(IND)).toMatchObject({
      objetocontrato: "a\r\nb\r\nc\r\nd",
      observaciones: "uno\r\n\r\ndos",
    });
    // El navegador devuelve LF al editar: el mismo texto no es un cambio.
    await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    avisos = [];
    const navegador = { objetocontrato: "a\nb\nc\nd", observaciones: "uno\n\ndos" };
    await rechaza(IND, navegador, 409, "Ningún cambio que guardar");

    // Un texto guardado con LF: sin tocarlo no hay cambio, y registrar otro campo no lo reescribe.
    await sql`UPDATE expedientes_legacy.tbexpedientes SET observaciones = E'x\\ny'
      WHERE idexpediente = ${IND}`.execute(bd.db);
    const conLf = { ...navegador, observaciones: "x\ny" };
    await rechaza(IND, conLf, 409, "Ningún cambio que guardar");
    expect((await registrar(IND, { ...conLf, titulo: "T1" })).statusCode).toBe(200);
    expect(await fila(IND)).toMatchObject({ titulo: "T1", observaciones: "x\ny" });
  });

  it("conserva tabuladores, saltos de línea y otro espacio Unicode: solo se recortan los espacios", async () => {
    const res = await registrar(IND, {
      observaciones: " \tlínea 1\r\n\nlínea 3\t ",
      objetocontrato: "\u00a0objeto\u00a0",
    });
    expect(res.statusCode, res.body).toBe(200);
    const f = await fila(IND);
    expect(f.observaciones).toBe("\tlínea 1\r\n\r\nlínea 3\t");
    expect(f.objetocontrato).toBe("\u00a0objeto\u00a0");
  });

  it("un cuerpo que solo añade espacios alrededor no es un cambio: 409 «Ningún cambio que guardar»", async () => {
    await rechaza(
      IND,
      { titulo: " Expediente base ", observaciones: "Observaciones  ", garantiameses: " 12" },
      409,
      "Ningún cambio que guardar",
    );
  });

  it("el ordinal con espacios se normaliza antes de comprobar que es numérico", async () => {
    const res = await registrar(LOTE_A, { ...CUERPO_LOTE_A, ordinal: " 5 " });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(LOTE_A)).ordinal).toBe("05");
  });
});

describe("EXP-088: el acceso a SharePoint se guarda como un enlace http(s) válido (S5 de la tarea de anexos)", () => {
  const MENSAJE = "El acceso a SharePoint debe ser un enlace http o https válido.";

  it.each([
    "texto libre",
    "javascript:alert(1)",
    "file:///c:/datos/a.txt",
    "ftp://ejemplo.invalid/a",
    "\\\\servidor\\carpeta",
    "ejemplo.invalid/a",
    "https://",
  ])(
    "rechaza «%s»: 409 con su mensaje y no guarda ni ese campo ni los demás cambios",
    async (valor) => {
      await rechaza(IND, { accesosharepoint: valor, titulo: "Otro título" }, 409, MENSAJE);
      expect((await fila(IND)).accesosharepoint).toBeNull();
    },
  );

  it("acepta http y https y los guarda (con espacios alrededor, recortados)", async () => {
    const https = await registrar(IND, { accesosharepoint: " https://ejemplo.invalid/sitio/a b " });
    expect(https.statusCode, https.body).toBe(200);
    expect((await fila(IND)).accesosharepoint).toBe("https://ejemplo.invalid/sitio/a b");
    const http = await registrar(IND, { accesosharepoint: "http://ejemplo.invalid/x?y=1#z" });
    expect(http.statusCode, http.body).toBe(200);
    expect((await fila(IND)).accesosharepoint).toBe("http://ejemplo.invalid/x?y=1#z");
  });

  it("vaciar el campo sigue permitido", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET accesosharepoint = 'https://ejemplo.invalid/a'
      WHERE idexpediente = ${IND}`.execute(bd.db);
    const res = await registrar(IND, { accesosharepoint: "" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(IND)).accesosharepoint).toBeNull();
  });

  it("un valor que ya estaba guardado sin ser un enlace no impide guardar otros cambios, y se conserva", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET accesosharepoint = '\\\\servidor\\carpeta'
      WHERE idexpediente = ${IND}`.execute(bd.db);
    const res = await registrar(IND, {
      accesosharepoint: "\\\\servidor\\carpeta",
      titulo: "Título nuevo",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await fila(IND)).toMatchObject({
      accesosharepoint: "\\\\servidor\\carpeta",
      titulo: "Título nuevo",
    });
  });

  it("cambiar ese valor heredado por otro que no es un enlace sí se rechaza", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET accesosharepoint = '\\\\servidor\\carpeta'
      WHERE idexpediente = ${IND}`.execute(bd.db);
    await rechaza(IND, { accesosharepoint: "\\\\servidor\\otra" }, 409, MENSAJE);
  });
});
