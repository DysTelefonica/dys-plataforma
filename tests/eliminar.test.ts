import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type {
  DependenciasExternas,
  ExpedienteConsultado,
  PuertoDependenciasExternas,
} from "../src/server/dependencias-externas/puerto.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { sembrar } from "../src/server/seed-datos.js";
import { respuestaEliminarSchema } from "../src/shared/eliminar.js";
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

/** Árbol sintético: AM > Lote > Basado, más un individual con todos los datos hijos y un testigo. */
const AM = 9101;
const LOTE = 9102;
const BASADO = 9103;
const INDIVIDUAL = 9104;
const TESTIGO = 9105;
const EMPRESA = 9100;
const IDS = [AM, LOTE, BASADO, INDIVIDUAL, TESTIGO];

/** Las 12 tablas que borra `ExpedienteOperaciones.Eliminar`, en su orden. */
const TABLAS = [
  "tbexpedientesconentidades",
  "tbexpedientessuministradores",
  "tbexpedienteshitos",
  "tbexpedientesanualidades",
  "tbexpedientesmodificados",
  "tbexpedientesresponsables",
  "tbexpedientescomerciales",
  "tbexpedientescpvs",
  "tbexpedienteslugaresejecucion",
  "tbexpedientespecal",
  "tbexpedientesracs",
  "tbexpedientes",
] as const;

const SIN: DependenciasExternas = {
  dpds: [],
  gestionesDeRiesgo: [],
  usuariosHps: [],
  noConformidades: [],
};

/** Adaptador de prueba: devuelve lo que se le diga y anota con qué expedientes se le consultó. */
function adaptador(devuelve: Partial<DependenciasExternas> = {}) {
  const consultas: ExpedienteConsultado[] = [];
  const puerto: PuertoDependenciasExternas = {
    async de(expediente) {
      consultas.push(expediente);
      return { ...SIN, ...devuelve };
    },
  };
  return { puerto, consultas };
}

async function arrancar(puerto?: PuertoDependenciasExternas) {
  await sembrarUsuarios(bd.db);
  return buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-14T10:00:00Z"),
    dependenciasExternas: puerto,
  });
}

/** Una fila en cada tabla hija del expediente, como la dejaría el Access. */
async function llenar(id: number) {
  const db = bd.db;
  await sql`INSERT INTO expedientes_legacy.tbexpedientesconentidades (idexpediente, cadenacontratistas)
    VALUES (${id}, 'ALFA')`.execute(db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
    (idexpediente, idsuministrador, contratistaprincipal, subcontratista, descripcon)
    VALUES (${id}, ${EMPRESA}, 'Sí', 'No', 'Adjudicatario')`.execute(db);
  await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion)
    VALUES (${id}, 'Hito')`.execute(db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientesanualidades (idexpediente, "año")
    VALUES (${id}, 2026)`.execute(db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientesmodificados (idexpediente, nmodificado)
    VALUES (${id}, 'M1')`.execute(db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables (idexpediente, idusuario)
    VALUES (${id}, 3)`.execute(db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientescomerciales (idexpediente, idcomercial)
    VALUES (${id}, 1)`.execute(db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientescpvs (idexpediente, idcpv)
    VALUES (${id}, 1)`.execute(db);
  await sql`INSERT INTO expedientes_legacy.tbexpedienteslugaresejecucion (idexpediente, idlugarejecucion)
    VALUES (${id}, 1)`.execute(db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
    VALUES (${id}, 1)`.execute(db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientesracs (idexpediente, idrac)
    VALUES (${id}, 1)`.execute(db);
}

/** Filas por tabla de las doce, para un expediente (`idexpediente`). */
async function filasDe(id: number) {
  const salida: Record<string, number> = {};
  for (const t of TABLAS) {
    const { rows } = await sql<{ n: string }>`
      SELECT count(*) AS n FROM ${sql.table(`expedientes_legacy.${t}`)}
      WHERE idexpediente = ${id}`.execute(bd.db);
    salida[t] = Number(rows[0]?.n);
  }
  return salida;
}

/** Todo lo que la eliminación podría tocar: las doce tablas y el resto de tablas legacy. */
async function foto() {
  const { rows } = await sql<{ tabla: string }>`
    SELECT table_name AS tabla FROM information_schema.tables
    WHERE table_schema = 'expedientes_legacy' ORDER BY table_name`.execute(bd.db);
  const filas: Record<string, unknown> = {};
  for (const { tabla } of rows) {
    const r = await sql<{ fila: unknown }>`
      SELECT to_jsonb(t) AS fila FROM ${sql.table(`expedientes_legacy.${tabla}`)} t
      `.execute(bd.db);
    filas[tabla] = r.rows.map((x) => JSON.stringify(x.fila)).sort();
  }
  return filas;
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbsuministradores
    (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
    VALUES (${EMPRESA}, 'Alfa Ingeniería', 'B99900100', 'ALFA', 'No')`.execute(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  for (const t of TABLAS) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)}
      WHERE idexpediente IN (${sql.join(IDS)})`.execute(bd.db);
  }
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, idexpedientepadre, titulo, codexp, cods4h, contratistaprincipal)
    VALUES (${AM}, NULL, 'Acuerdo marco', 'EXP/AM', NULL, 'No'),
           (${LOTE}, ${AM}, 'Lote', 'EXP/LOTE', 'S4H-LOTE', 'No'),
           (${BASADO}, ${LOTE}, 'Basado', 'EXP/BASADO', NULL, 'No'),
           (${INDIVIDUAL}, NULL, 'Individual', 'EXP/IND', 'S4H-IND', 'No'),
           (${TESTIGO}, NULL, 'Testigo', 'EXP/TESTIGO', NULL, 'No')`.execute(bd.db);
  for (const id of [INDIVIDUAL, TESTIGO]) await llenar(id);
  app = await arrancar();
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

const eliminar = (id: number | string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "DELETE", url: `/api/expedientes/${id}`, headers });
const existe = async (id: number) => (await filasDe(id)).tbexpedientes === 1;

describe("DELETE /api/expedientes/:id", () => {
  it("borra el expediente y una fila de cada una de las otras once tablas; no toca el resto", async () => {
    expect(await filasDe(INDIVIDUAL)).toEqual(Object.fromEntries(TABLAS.map((t) => [t, 1])));
    const antes = await foto();

    const res = await eliminar(INDIVIDUAL);
    expect(res.statusCode, res.body).toBe(200);
    expect(respuestaEliminarSchema.parse(res.json())).toEqual({ id: INDIVIDUAL, idpadre: null });

    expect(await filasDe(INDIVIDUAL)).toEqual(Object.fromEntries(TABLAS.map((t) => [t, 0])));
    // Lo demás (el testigo, la empresa, TbUltimoCambio, E2E…) queda exactamente igual.
    const despues = await foto();
    for (const tabla of Object.keys(antes)) {
      if (TABLAS.includes(tabla as (typeof TABLAS)[number])) continue;
      expect(despues[tabla], tabla).toEqual(antes[tabla]);
    }
    expect(await filasDe(TESTIGO)).toEqual(Object.fromEntries(TABLAS.map((t) => [t, 1])));
  });

  it("las jurídicas del expediente se van por la cascada de la clave foránea; las del testigo quedan", async () => {
    const jur = (id: number) =>
      sql<{ n: string }>`SELECT count(*) AS n FROM expedientes_legacy.tbexpedientesjuridicas
        WHERE idexpediente = ${id}`
        .execute(bd.db)
        .then((r) => Number(r.rows[0]?.n));
    for (const id of [INDIVIDUAL, TESTIGO]) {
      await sql`INSERT INTO expedientes_legacy.tbexpedientesjuridicas
        (idexpedientejuridica, idexpediente, idjuridica, idsuministrador, contratistaprincipal, subcontratista)
        VALUES (${id * 10 + 1}, ${id}, 1, ${EMPRESA}, 'Sí', 'No'),
               (${id * 10 + 2}, ${id}, 2, ${EMPRESA}, 'No', 'Sí')`.execute(bd.db);
    }
    const res = await eliminar(INDIVIDUAL);
    expect(res.statusCode, res.body).toBe(200);
    expect(await jur(INDIVIDUAL)).toBe(0);
    // Hitos y modificados no tienen clave foránea: los borra la propia eliminación.
    expect(await filasDe(INDIVIDUAL)).toEqual(Object.fromEntries(TABLAS.map((t) => [t, 0])));
    expect(await jur(TESTIGO)).toBe(2);
    expect(await filasDe(TESTIGO)).toEqual(Object.fromEntries(TABLAS.map((t) => [t, 1])));
  });

  it("un basado se elimina y la respuesta da su lote para reseleccionarlo; un lote, su AM", async () => {
    const basado = await eliminar(BASADO);
    expect(basado.statusCode, basado.body).toBe(200);
    expect(basado.json()).toEqual({ id: BASADO, idpadre: LOTE });
    expect(await existe(BASADO)).toBe(false);

    const lote = await eliminar(LOTE);
    expect(lote.statusCode, lote.body).toBe(200);
    expect(lote.json()).toEqual({ id: LOTE, idpadre: AM });
    expect(await existe(LOTE)).toBe(false);
    expect(await existe(AM)).toBe(true);
  });

  it("si de él derivan otros expedientes lo rechaza con 409 y el mensaje del legacy, sin consultar al puerto ni cambiar nada", async () => {
    await app.close();
    const { puerto, consultas } = adaptador({ dpds: ["DPD-1"] });
    app = await arrancar(puerto);
    cookie = await sesionDe(app, TRAMITADORA);
    const antes = await foto();
    for (const id of [AM, LOTE]) {
      const res = await eliminar(id);
      expect(res.statusCode, String(id)).toBe(409);
      expect(res.json()).toEqual({
        error: "De este elemento derivan otros expedientes (Lotes o Basados). Elimínelos primero.",
      });
    }
    expect(consultas).toEqual([]);
    expect(await foto()).toEqual(antes);
  });

  it("404 si no existe y no cambia nada; 400 si el identificador no es válido", async () => {
    const antes = await foto();
    const falta = await eliminar(999999);
    expect(falta.statusCode).toBe(404);
    expect(falta.json()).toEqual({ error: "Expediente no encontrado." });
    const mal = await eliminar("abc");
    expect(mal.statusCode).toBe(400);
    expect(await foto()).toEqual(antes);
  });
});

describe("puerto de dependencias externas", () => {
  it("sin adaptador propio, el del MVP responde «sin dependencias» y se elimina", async () => {
    // `app` se creó sin adaptador: es el del MVP.
    const res = await eliminar(TESTIGO);
    expect(res.statusCode, res.body).toBe(200);
  });

  it("si el adaptador no puede leer otra aplicación, la baja falla y no se borra nada", async () => {
    await app.close();
    app = await arrancar({
      async de() {
        throw new Error("otra aplicación no responde");
      },
    });
    cookie = await sesionDe(app, TRAMITADORA);
    const antes = await foto();
    const res = await eliminar(INDIVIDUAL);
    expect(res.statusCode).toBe(500);
    expect(await foto()).toEqual(antes);
  });

  it("se consulta con el id y los códigos CodExp y CodS4H del expediente (vacíos si faltan)", async () => {
    await app.close();
    const { puerto, consultas } = adaptador();
    app = await arrancar(puerto);
    cookie = await sesionDe(app, TRAMITADORA);
    expect((await eliminar(INDIVIDUAL)).statusCode).toBe(200);
    expect((await eliminar(TESTIGO)).statusCode).toBe(200);
    expect(consultas).toEqual([
      { id: INDIVIDUAL, codExp: "EXP/IND", codS4H: "S4H-IND" },
      { id: TESTIGO, codExp: "EXP/TESTIGO", codS4H: "" },
    ]);
  });

  const BLOQUEOS: [string, Partial<DependenciasExternas>, string][] = [
    [
      "DPD de AGEDYS",
      { dpds: ["DPD-1", "DPD-2"] },
      "Este expediente está vinculado a los DPDs: \nDPD-1\nDPD-2",
    ],
    [
      "gestiones de riesgo",
      { gestionesDeRiesgo: ["RIE-1", "RIE-2"] },
      "Este expediente tiene Gestiones de Riesgo asociadas: \nRIE-1\nRIE-2",
    ],
    [
      "usuarios de HPS",
      { usuariosHps: ["Persona Prueba04"] },
      "Este expediente está en uso por usuarios de HPS: \nPersona Prueba04",
    ],
    [
      "no conformidades",
      { noConformidades: ["NC-7", "NC-8"] },
      "Este expediente tiene No Conformidades asociadas: \nNC-7\nNC-8",
    ],
  ];

  it.each(BLOQUEOS)(
    "%s: bloquea con 409 y el mensaje del legacy, y no cambia nada",
    async (_n, devuelve, mensaje) => {
      await app.close();
      app = await arrancar(adaptador(devuelve).puerto);
      cookie = await sesionDe(app, TRAMITADORA);
      const antes = await foto();
      const res = await eliminar(INDIVIDUAL);
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toEqual({ error: mensaje });
      expect(await foto()).toEqual(antes);
    },
  );

  it("con varias dependencias gana la primera del legacy: DPD, riesgos, HPS, no conformidades", async () => {
    await app.close();
    const todas = {
      dpds: ["DPD-1"],
      gestionesDeRiesgo: ["RIE-1"],
      usuariosHps: ["Ana"],
      noConformidades: ["NC-1"],
    };
    const orden: [Partial<DependenciasExternas>, RegExp][] = [
      [todas, /^Este expediente está vinculado a los DPDs/],
      [{ ...todas, dpds: [] }, /^Este expediente tiene Gestiones de Riesgo/],
      [
        { ...todas, dpds: [], gestionesDeRiesgo: [] },
        /^Este expediente está en uso por usuarios de HPS/,
      ],
      [{ noConformidades: ["NC-1"] }, /^Este expediente tiene No Conformidades/],
    ];
    for (const [devuelve, mensaje] of orden) {
      app = await arrancar(adaptador(devuelve).puerto);
      cookie = await sesionDe(app, TRAMITADORA);
      const res = await eliminar(INDIVIDUAL);
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatch(mensaje);
      await app.close();
    }
    app = await arrancar();
    cookie = await sesionDe(app, TRAMITADORA);
  });
});

describe("permisos", () => {
  it("«Actuar como» sobre un sujeto Técnico, aun confirmando, da 403 y no cambia nada", async () => {
    const headers = await sesionDe(app, MARTA);
    const { id } = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", CONSULTA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: id, motivo: "Probar permisos del sujeto", minutos: 30 },
    });
    expect(inicio.statusCode).toBe(201);
    const actuar = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: { motivo: "Probar eliminar como técnico" },
    });
    expect(actuar.statusCode).toBe(200);
    const antes = await foto();
    const res = await eliminar(INDIVIDUAL, { ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode).toBe(403);
    expect(await foto()).toEqual(antes);
  });

  it("un perfil Consulta (permiso Técnico) recibe 403 y no cambia nada", async () => {
    const antes = await foto();
    const res = await eliminar(INDIVIDUAL, await sesionDe(app, CONSULTA));
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      error: "Solo las personas tramitadoras pueden eliminar expedientes.",
    });
    expect(await foto()).toEqual(antes);
  });

  it("sin sesión da 401 y no cambia nada", async () => {
    const antes = await foto();
    expect((await eliminar(INDIVIDUAL, {})).statusCode).toBe(401);
    expect(await foto()).toEqual(antes);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const headers = await sesionDe(app, MARTA);
    const { id } = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: id, motivo: "Revisar la búsqueda de una tramitadora", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers,
        payload: { motivo: "Eliminar un expediente duplicado" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return headers;
  }

  it("«Ver como» no elimina: 403 de solo lectura y no cambia nada", async () => {
    const antes = await foto();
    const res = await eliminar(INDIVIDUAL, await suplantar("ver"));
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toMatch(/^Solo lectura/);
    expect(await foto()).toEqual(antes);
  });

  it("«Actuar como» sin confirmar da 428 y no cambia nada; confirmando, elimina y audita", async () => {
    const antes = await foto();
    const headers = await suplantar("actuar");
    const sin = await eliminar(INDIVIDUAL, headers);
    expect(sin.statusCode).toBe(428);
    expect(await foto()).toEqual(antes);

    const con = await eliminar(INDIVIDUAL, { ...headers, "x-confirmar-actuar": "1" });
    expect(con.statusCode, con.body).toBe(200);
    expect(await existe(INDIVIDUAL)).toBe(false);
    const { rows } = await sql<{ metodo: string; ruta: string; resultado: number | null }>`
      SELECT metodo, ruta, resultado FROM expedientes.auditoria
      WHERE metodo = 'DELETE' ORDER BY id`.execute(bd.db);
    expect(rows).toEqual([
      { metodo: "DELETE", ruta: `/api/expedientes/${INDIVIDUAL}`, resultado: 428 },
      { metodo: "DELETE", ruta: `/api/expedientes/${INDIVIDUAL}`, resultado: 200 },
    ]);
  });
});
