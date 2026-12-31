import { MAX_FILAS_EXPORTACION } from "@dys/excel";
import { createLogger } from "@dys/registro";
import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import {
  type CompiledQuery,
  type DatabaseConnection,
  type Driver,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  type QueryResult,
} from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import {
  construirConsultaConteo,
  construirConsultaExportacion,
  construirConsultaRegistros,
} from "../src/server/buscador.js";
import { loadConfig } from "../src/server/config.js";
import type { Database } from "../src/server/db.js";
import {
  construirQueryRegistros,
  consultaRegistrosSchema,
  tieneCriteriosActivos,
} from "../src/shared/buscador.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

function crearKyselyCompilacion(): Kysely<Database> {
  return new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
}

function crearKyselySimulado(
  manejador: (sqlText: string, params: readonly unknown[]) => QueryResult<unknown>,
): { db: Kysely<Database>; consultas: CompiledQuery[] } {
  const consultas: CompiledQuery[] = [];
  const conexion: DatabaseConnection = {
    async executeQuery<R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> {
      consultas.push(compiledQuery);
      return manejador(compiledQuery.sql, compiledQuery.parameters) as QueryResult<R>;
    },
    streamQuery(): AsyncIterableIterator<never> {
      throw new Error("Streaming not used in unit tests");
    },
  };
  const driver: Driver = {
    async init() {},
    async acquireConnection() {
      return conexion;
    },
    async beginTransaction() {},
    async commitTransaction() {},
    async rollbackTransaction() {},
    async releaseConnection() {},
    async destroy() {},
  };
  const db = new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => driver,
      createIntrospector: (d) => new PostgresIntrospector(d),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  return { db, consultas };
}

describe("consultaRegistrosSchema validation and allowlist enforcement", () => {
  it("accepts empty query and marks tieneCriteriosActivos as false", () => {
    const parsed = consultaRegistrosSchema.parse({});
    expect(parsed.pagina).toBe(1);
    expect(parsed.porPagina).toBe(25);
    expect(parsed.orden).toBe("tipo_asc");
    expect(tieneCriteriosActivos(parsed)).toBe(false);
  });

  it("marks tieneCriteriosActivos true when only tipo is selected", () => {
    const parsed = consultaRegistrosSchema.parse({ tipo: "13" });
    expect(parsed.tipo).toBe(13);
    expect(tieneCriteriosActivos(parsed)).toBe(true);
  });

  it("rejects non-existent type ID 14 and out-of-range page sizes", () => {
    expect(consultaRegistrosSchema.safeParse({ tipo: "14" }).success).toBe(false);
    expect(consultaRegistrosSchema.safeParse({ tipo: "99" }).success).toBe(false);
    expect(consultaRegistrosSchema.safeParse({ porPagina: "101" }).success).toBe(false);
    expect(consultaRegistrosSchema.safeParse({ pagina: "0" }).success).toBe(false);
  });

  it("rejects invalid calendar dates and inverted date ranges", () => {
    expect(consultaRegistrosSchema.safeParse({ desde: "2026-02-30" }).success).toBe(false);
    expect(
      consultaRegistrosSchema.safeParse({ desde: "2026-03-10", hasta: "2026-03-01" }).success,
    ).toBe(false);
    expect(
      consultaRegistrosSchema.safeParse({ desde: "2026-03-01", hasta: "2026-03-10" }).success,
    ).toBe(true);
  });

  it("rejects campos without tipo and rejects SQL injection or foreign column names in campos", () => {
    expect(
      consultaRegistrosSchema.safeParse({
        campos: JSON.stringify({ clasificacion: "Confidencial" }),
      }).success,
    ).toBe(false);

    expect(
      consultaRegistrosSchema.safeParse({
        tipo: "1",
        campos: JSON.stringify({ "clasificacion; DROP TABLE tb0adjuntos--": "x" }),
      }).success,
    ).toBe(false);

    // Column from type 13 cannot be used on type 1
    expect(
      consultaRegistrosSchema.safeParse({
        tipo: "1",
        campos: JSON.stringify({ modoentradacorrespondencia: "Mano" }),
      }).success,
    ).toBe(false);

    // Valid extra fields (text, list, and date range) on type 1 succeed
    const valido = consultaRegistrosSchema.parse({
      tipo: "1",
      campos: JSON.stringify({
        clasificacion: "Confidencial",
        fecharecibidomatclasificadosintegracion__desde: "2026-01-01",
        fecharecibidomatclasificadosintegracion__hasta: "2026-01-31",
      }),
    });
    expect(valido.campos).toEqual({
      clasificacion: "Confidencial",
      fecharecibidomatclasificadosintegracion__desde: "2026-01-01",
      fecharecibidomatclasificadosintegracion__hasta: "2026-01-31",
    });
  });

  it("round-trips query serialization via construirQueryRegistros", () => {
    const filtros = consultaRegistrosSchema.parse({
      tipo: "13",
      q: "oficio",
      tde: "1",
      tme: "1",
      desde: "2026-01-01",
      hasta: "2026-03-31",
      orden: "fecha_desc",
      pagina: "2",
      porPagina: "50",
      campos: JSON.stringify({ modoentradacorrespondencia: "Mano" }),
    });
    const params = construirQueryRegistros(filtros, true);
    const reParsed = consultaRegistrosSchema.parse(Object.fromEntries(params.entries()));
    expect(reParsed).toEqual(filtros);
  });
});

describe("SQL query builder compilation", () => {
  const db = crearKyselyCompilacion();

  it("unions all 21 certified tables when no tipo is set and never references ID 14", () => {
    const consulta = consultaRegistrosSchema.parse({ q: "evaluación" });
    const compiled = construirConsultaRegistros(consulta).compile(db);
    const unions = compiled.sql.match(/\bUNION ALL\b/g) ?? [];
    expect(unions).toHaveLength(20);
    expect(compiled.sql).toContain("translate(lower(");
    expect(compiled.sql).toContain("strpos(");
    expect(compiled.sql).toContain("tb0adjuntos");
    expect(compiled.sql).toContain("tb0registrosrelacionados");
    expect(compiled.sql).toContain("ORDER BY p.tipo_alias ASC, p.id_tipo ASC, p.id ASC");
    expect(compiled.parameters).toContain("evaluación");
  });

  it("builds half-open day bounds for dates and AND-combined jurídicas flags", () => {
    const consulta = consultaRegistrosSchema.parse({
      tipo: "10",
      desde: "2026-02-01",
      hasta: "2026-02-28",
      tde: "1",
      tis: "1",
      orden: "fecha_desc",
    });
    const compiled = construirConsultaRegistros(consulta).compile(db);
    expect(compiled.sql).not.toContain("UNION ALL");
    expect(compiled.sql).toContain('r."fechaacreditacionsistema" >= $');
    expect(compiled.sql).toContain('r."fechaacreditacionsistema" < ($');
    expect(compiled.sql).toContain("::date + 1)");
    expect(compiled.sql).toContain("lower(coalesce(r.juridicatde, '')) = 'sí'");
    expect(compiled.sql).toContain("lower(coalesce(r.juridicatis, '')) = 'sí'");
    expect(compiled.sql).toContain("ORDER BY p.fecha_ord DESC NULLS LAST");
    expect(compiled.parameters).toContain("2026-02-01");
    expect(compiled.parameters).toContain("2026-02-28");
  });

  it("parameterizes user values and builds count and export queries cleanly", () => {
    const consulta = consultaRegistrosSchema.parse({
      tipo: "22",
      campos: JSON.stringify({
        clasificacionauditoria: "Técnica",
        nrefnormativa: "NRM' OR 1=1--",
      }),
    });
    const conteo = construirConsultaConteo(consulta).compile(db);
    const exp = construirConsultaExportacion(consulta, MAX_FILAS_EXPORTACION).compile(db);
    expect(conteo.sql).not.toContain("OR 1=1");
    expect(conteo.parameters).toContain("NRM' OR 1=1--");
    expect(conteo.parameters).toContain("Técnica");
    expect(exp.sql).toContain("u.id AS c0");
    expect(exp.sql).toContain("u.fecha AS c4");
    expect(exp.parameters).toContain(MAX_FILAS_EXPORTACION);
  });
});

describe("HTTP routes without DB (503, 400 validation, auth guards)", () => {
  let claves: Claves;
  let app: FastifyInstance;

  beforeEach(async () => {
    claves = await crearClaves();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), { logger });
  });
  afterEach(() => app.close());

  const conPase = async (permisos: Record<string, boolean> = { EsUsuarioTecnico: true }) => ({
    [CABECERA_PASE]: await firmarPase(claves, permisos),
  });

  it.each([
    "/api/tipos",
    "/api/tipos/exportar.xlsx",
    "/api/tipos/13/opciones",
    "/api/registros",
    "/api/registros/exportar.xlsx?tipo=1",
    "/api/registros/1/1/resumen",
  ])("rejects unauthenticated GET %s with 401", async (url) => {
    const res = await app.inject({ url });
    expect(res.statusCode).toBe(401);
  });

  it.each([
    "/api/tipos",
    "/api/tipos/exportar.xlsx",
    "/api/tipos/13/opciones",
    "/api/registros?tipo=1",
    "/api/registros/exportar.xlsx?tipo=1",
    "/api/registros/1/1/resumen",
  ])("rejects unauthorized user on GET %s with 403", async (url) => {
    const res = await app.inject({ url, headers: await conPase({}) });
    expect(res.statusCode).toBe(403);
  });

  it.each([
    "/api/tipos",
    "/api/tipos/exportar.xlsx",
    "/api/tipos/13/opciones",
    "/api/registros?tipo=1",
    "/api/registros/exportar.xlsx?tipo=1",
    "/api/registros/1/1/resumen",
  ])("returns clean 503 on GET %s when db is absent", async (url) => {
    const res = await app.inject({ url, headers: await conPase() });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: expect.stringContaining("base de datos") });
  });

  it.each([
    "/api/tipos/14/opciones",
    "/api/tipos/abc/opciones",
    "/api/registros?tipo=14",
    "/api/registros?tipo=1&campos=%7B%22col_falsa%22%3A%22x%22%7D",
    "/api/registros/14/1/resumen",
    "/api/registros/1/0/resumen",
    "/api/registros/exportar.xlsx?desde=2026-03-10&hasta=2026-03-01",
  ])("rejects invalid parameters on GET %s with 400 before touching DB", async (url) => {
    const res = await app.inject({ url, headers: await conPase() });
    expect(res.statusCode).toBe(400);
  });
});

describe("HTTP routes with simulated DB (empty-criteria rule, Excel limit & stream)", () => {
  let claves: Claves;
  let app: FastifyInstance;
  let totalSimulado = 0;

  beforeEach(async () => {
    totalSimulado = 1;
    claves = await crearClaves();
    const { db } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("AS total FROM")) {
        return { rows: [{ total: totalSimulado }] };
      }
      if (sqlText.includes("FROM seguridad_legacy.tb0tiporegistros")) {
        return {
          rows: [
            {
              idtiporegistro: 1,
              tiporegistro: "Solicitud de integración",
              aliastiporegistro: "Integración",
              descripcion: "Solicitudes de integración de material clasificado.",
            },
          ],
        };
      }
      if (sqlText.includes("u.id AS c0")) {
        return {
          rows: [
            {
              c0: 1,
              c1: 1,
              c2: "Solicitud de integración",
              c3: "Solicitud integración equipo prueba 01",
              c4: "2026-01-10",
            },
          ],
        };
      }
      return { rows: [] };
    });
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
  });

  afterEach(() => app.close());

  it("returns requiereFiltro=true without scanning tables when no filter or type is set", async () => {
    const headers = { [CABECERA_PASE]: await firmarPase(claves) };
    const res = await app.inject({ url: "/api/registros", headers });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      filas: [],
      total: 0,
      pagina: 1,
      porPagina: 25,
      requiereFiltro: true,
    });
  });

  it("returns 400 on Excel export when criteria are empty or exceed MAX_FILAS_EXPORTACION", async () => {
    const headers = { [CABECERA_PASE]: await firmarPase(claves) };

    const sinFiltros = await app.inject({ url: "/api/registros/exportar.xlsx", headers });
    expect(sinFiltros.statusCode).toBe(400);

    totalSimulado = MAX_FILAS_EXPORTACION + 1;
    const pasadoTope = await app.inject({
      url: "/api/registros/exportar.xlsx?tipo=1",
      headers,
    });
    expect(pasadoTope.statusCode).toBe(400);
    expect(pasadoTope.json().error).toContain("10.000");
    expect(pasadoTope.json().error).toContain("registros");
  });

  it("streams valid xlsx files for both /api/tipos/exportar.xlsx and /api/registros/exportar.xlsx", async () => {
    const headers = { [CABECERA_PASE]: await firmarPase(claves) };

    const resTipos = await app.inject({ url: "/api/tipos/exportar.xlsx", headers });
    expect(resTipos.statusCode).toBe(200);
    expect(resTipos.headers["content-type"]).toContain("spreadsheetml");
    const libroTipos = new ExcelJS.Workbook();
    await libroTipos.xlsx.load(Buffer.from(resTipos.rawPayload) as never);
    const hojaTipos = libroTipos.worksheets[0];
    expect(hojaTipos?.getRow(1).values).toEqual([
      undefined,
      "IDTipoRegistro",
      "TipoRegistro",
      "Descripción",
    ]);
    expect(hojaTipos?.getRow(2).values).toEqual([
      undefined,
      1,
      "Integración",
      "Solicitudes de integración de material clasificado.",
    ]);

    const resReg = await app.inject({ url: "/api/registros/exportar.xlsx?tipo=1", headers });
    expect(resReg.statusCode).toBe(200);
    const libroReg = new ExcelJS.Workbook();
    await libroReg.xlsx.load(Buffer.from(resReg.rawPayload) as never);
    const hojaReg = libroReg.worksheets[0];
    expect(hojaReg?.getRow(1).values).toEqual([
      undefined,
      "IDRegistro",
      "IDTipoRegistro",
      "Tipo",
      "Asunto",
      "Fecha",
    ]);
    expect(hojaReg?.getRow(2).getCell(1).value).toBe(1);
    expect(hojaReg?.getRow(2).getCell(4).value).toBe("Solicitud integración equipo prueba 01");
  });
});
