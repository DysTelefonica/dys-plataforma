import type { PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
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
import { loadConfig } from "../src/server/config.js";
import type { Database } from "../src/server/db.js";
import {
  construirConsultaConteoRelaciones,
  construirConsultaExportacionRelaciones,
  construirConsultaRelaciones,
} from "../src/server/relaciones.js";
import {
  construirQueryRelaciones,
  consultaRelacionesSchema,
  detalleRelacionesSchema,
  paramsRelacionRegistroSchema,
  respuestaRelacionesSchema,
} from "../src/shared/relaciones.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

function crearLoggerConCaptura() {
  const lineas: string[] = [];
  const destino = {
    write: (linea: string) => {
      lineas.push(linea);
    },
  };
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    stdout: destino,
    stderr: destino,
  });
  return { logger, lineas };
}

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

const almacenDummy: PuertoAlmacenAnexos = {
  guardar: async () => {
    throw new Error("not used");
  },
  recibir: async () => {
    throw new Error("not used");
  },
  leer: async () => {
    throw new Error("not used");
  },
  borrar: async () => {
    throw new Error("not used");
  },
  existe: async () => false,
};

async function leerHojaXlsx(buffer: Buffer): Promise<ExcelJS.CellValue[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<ExcelJS.Workbook["xlsx"]["load"]>[0]);
  const hoja = wb.worksheets[0];
  if (!hoja) throw new Error("Workbook has no worksheet");
  const filas: ExcelJS.CellValue[][] = [];
  hoja.eachRow((row) => {
    filas.push((row.values as ExcelJS.CellValue[]).slice(1));
  });
  return filas;
}

describe("relaciones shared schemas", () => {
  it("validates query filters and round-trips construirQueryRelaciones", () => {
    const parsed = consultaRelacionesSchema.parse({
      tipo: "13",
      q: "oficio prueba",
      tde: "1",
      tsol: "true",
      pagina: "2",
      porPagina: "50",
    });
    expect(parsed).toEqual({
      tipo: 13,
      q: "oficio prueba",
      tde: true,
      tme: false,
      tsol: true,
      tis: false,
      pagina: 2,
      porPagina: 50,
    });

    const params = construirQueryRelaciones(parsed, true);
    expect(consultaRelacionesSchema.parse(Object.fromEntries(params.entries()))).toEqual(parsed);
  });

  it("rejects non-existent type ID 14 and out-of-range parameters", () => {
    expect(consultaRelacionesSchema.safeParse({ tipo: "14" }).success).toBe(false);
    expect(consultaRelacionesSchema.safeParse({ porPagina: "101" }).success).toBe(false);
    expect(consultaRelacionesSchema.safeParse({ pagina: "0" }).success).toBe(false);
    expect(paramsRelacionRegistroSchema.safeParse({ idTipo: "14", id: "1" }).success).toBe(false);
    expect(paramsRelacionRegistroSchema.safeParse({ idTipo: "13", id: "0" }).success).toBe(false);
  });
});

describe("relaciones SQL query builder compilation", () => {
  const db = crearKyselyCompilacion();

  it("joins all 21 certified types with bidirectional participantes CTE and orders by tipoAlias, idTipo, id", () => {
    const consulta = consultaRelacionesSchema.parse({ q: "evaluación", tde: "1", tis: "1" });
    const compiled = construirConsultaRelaciones(consulta).compile(db);

    expect(compiled.sql).toContain("WITH participantes AS");
    expect(compiled.sql).toContain("idtiporegistroarelacionar");
    expect(compiled.sql).toContain("idtiporegistrorelacionado");
    const unions = compiled.sql.match(/\bUNION ALL\b/g) ?? [];
    expect(unions).toHaveLength(20);
    expect(compiled.sql).toContain("translate(lower(");
    expect(compiled.sql).toContain("strpos(");
    expect(compiled.sql).toContain("lower(coalesce(r.juridicatde, '')) = 'sí'");
    expect(compiled.sql).toContain("lower(coalesce(r.juridicatis, '')) = 'sí'");
    expect(compiled.sql).toContain("ORDER BY p.tipo_alias ASC, p.id_tipo ASC, p.id ASC");
    expect(compiled.parameters).toContain("evaluación");
  });

  it("builds single-type count and 9-column export queries when tipo is selected", () => {
    const consulta = consultaRelacionesSchema.parse({ tipo: "13" });
    const conteo = construirConsultaConteoRelaciones(consulta).compile(db);
    const exp = construirConsultaExportacionRelaciones(consulta, MAX_FILAS_EXPORTACION).compile(db);

    expect(conteo.sql).not.toContain("UNION ALL");
    expect(conteo.sql).toContain("tbcorrespondencia");
    expect(exp.sql).toContain("u.id AS c0");
    expect(exp.sql).toContain("AS c8");
    expect(exp.parameters).toContain(MAX_FILAS_EXPORTACION);
  });

  it("matches numeric #id token against PK in addition to asunto and notas", () => {
    const consulta = consultaRelacionesSchema.parse({ tipo: "13", q: "#42" });
    const compiled = construirConsultaRelaciones(consulta).compile(db);
    expect(compiled.sql).toContain('r."idcorrespondencia" = $');
    expect(compiled.parameters).toContain(42);
  });
});

describe("relaciones HTTP routes without DB (401, 403, 400, 503)", () => {
  let claves: Claves;
  let app: FastifyInstance;

  beforeEach(async () => {
    claves = await crearClaves();
    const { logger } = crearLoggerConCaptura();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), { logger });
  });
  afterEach(() => app.close());

  const conPase = async (permisos: Record<string, boolean> = { EsUsuarioTecnico: true }) => ({
    [CABECERA_PASE]: await firmarPase(claves, permisos),
  });

  it.each([
    "/api/relaciones",
    "/api/relaciones/exportar.xlsx",
    "/api/relaciones/13/1",
    "/api/relaciones/13/1/exportar.xlsx",
  ])("enforces 401 unauthenticated, 403 unauthorized, and 503 without DB on %s", async (url) => {
    expect((await app.inject({ url })).statusCode).toBe(401);
    expect((await app.inject({ url, headers: await conPase({}) })).statusCode).toBe(403);
    expect((await app.inject({ url, headers: await conPase() })).statusCode).toBe(503);
  });

  it.each([
    "/api/relaciones?tipo=14",
    "/api/relaciones/exportar.xlsx?tipo=99",
    "/api/relaciones/14/1",
    "/api/relaciones/13/0",
    "/api/relaciones/13/abc/exportar.xlsx",
  ])("returns 400 on invalid parameters for %s", async (url) => {
    const res = await app.inject({ url, headers: await conPase() });
    expect(res.statusCode).toBe(400);
  });
});

describe("relaciones HTTP routes with simulated DB and Excel exports", () => {
  let claves: Claves;

  beforeEach(async () => {
    claves = await crearClaves();
  });

  it("returns paginated master list, bidirectional detail with jurídicas, and 404 when record is missing", async () => {
    const { logger } = crearLoggerConCaptura();
    const { db } = crearKyselySimulado((sqlText, params) => {
      if (sqlText.includes("SELECT coalesce(sum(n), 0)::int AS total")) {
        return { rows: [{ total: 1 }] };
      }
      if (sqlText.includes("AS relaciones_count")) {
        return {
          rows: [
            {
              id: 1,
              id_tipo: 13,
              tipo: "Correspondencia",
              tipo_alias: "Correspondencia",
              asunto: "Oficio de entrada prueba 01",
              fecha: "2026-02-07",
              j_tde: true,
              j_tme: false,
              j_tsol: true,
              j_tis: false,
              relaciones_count: 2,
              adjuntos_count: 1,
            },
          ],
        };
      }
      if (sqlText.includes("tbcorrespondencia") && params[0] === 999) {
        return { rows: [] };
      }
      if (sqlText.includes("tbcorrespondencia")) {
        return {
          rows: [
            {
              id: 1,
              asunto: "Oficio de entrada prueba 01",
              fecha: "2026-02-07",
              j_tde: true,
              j_tme: false,
              j_tsol: true,
              j_tis: false,
            },
          ],
        };
      }
      if (sqlText.includes("FROM seguridad_legacy.tb0registrosrelacionados")) {
        return {
          rows: [
            { id_relacion: 2, tipo_a: 5, reg_a: 1, tipo_b: 13, reg_b: 1 },
            { id_relacion: 5, tipo_a: 13, reg_a: 1, tipo_b: 20, reg_b: 2 },
          ],
        };
      }
      if (sqlText.includes("FROM seguridad_legacy.tb0adjuntos")) {
        return {
          rows: [
            {
              id: 3,
              nombre_local: "oficio-entrada-01.pdf",
              nombre_almacen: "13_00003.pdf",
              fecha: "2026-02-07",
              encriptado: true,
            },
          ],
        };
      }
      if (sqlText.includes("tbbuzonte")) {
        return {
          rows: [
            {
              id: 1,
              asunto: "Consulta buzón prueba 01",
              fecha: "2026-01-28",
              j_tde: true,
              j_tme: false,
              j_tsol: false,
              j_tis: false,
            },
          ],
        };
      }
      if (sqlText.includes("tbplanesseguridad")) {
        return {
          rows: [
            {
              id: 2,
              asunto: "Procedimiento gestión prueba 02",
              fecha: "2026-03-15",
              j_tde: false,
              j_tme: true,
              j_tsol: false,
              j_tis: true,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: almacenDummy,
    });
    try {
      const headers = { [CABECERA_PASE]: await firmarPase(claves) };

      const resLista = await app.inject({ url: "/api/relaciones", headers });
      expect(resLista.statusCode).toBe(200);
      const lista = respuestaRelacionesSchema.parse(resLista.json());
      expect(lista.total).toBe(1);
      expect(lista.filas[0]).toEqual({
        id: 1,
        idTipo: 13,
        tipo: "Correspondencia",
        tipoAlias: "Correspondencia",
        asunto: "Oficio de entrada prueba 01",
        fecha: "2026-02-07",
        juridicas: { tde: true, tme: false, tsol: true, tis: false },
        relacionesCount: 2,
        adjuntosCount: 1,
      });

      const res404 = await app.inject({ url: "/api/relaciones/13/999", headers });
      expect(res404.statusCode).toBe(404);
      const res404Exp = await app.inject({
        url: "/api/relaciones/13/999/exportar.xlsx",
        headers,
      });
      expect(res404Exp.statusCode).toBe(404);

      const resDetalle = await app.inject({ url: "/api/relaciones/13/1", headers });
      expect(resDetalle.statusCode).toBe(200);
      const detalle = detalleRelacionesSchema.parse(resDetalle.json());
      expect(detalle.almacenDisponible).toBe(true);
      expect(detalle.relacionados).toEqual([
        {
          idRelacion: 2,
          idTipo: 5,
          tipo: "BUZÓN TE_Seguridad_Industrial",
          tipoAlias: "Buzón TE",
          idRegistro: 1,
          asunto: "Consulta buzón prueba 01",
          fecha: "2026-01-28",
          juridicas: { tde: true, tme: false, tsol: false, tis: false },
          direccion: "destino",
        },
        {
          idRelacion: 5,
          idTipo: 20,
          tipo: "Planes y Procedimientos de Seguridad",
          tipoAlias: "Planes",
          idRegistro: 2,
          asunto: "Procedimiento gestión prueba 02",
          fecha: "2026-03-15",
          juridicas: { tde: false, tme: true, tsol: false, tis: true },
          direccion: "origen",
        },
      ]);
      expect(detalle.adjuntos).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it("exports 9-column Excel for master list, adds the origin to the detail, enforces MAX_FILAS_EXPORTACION, and logs opaque D106 audit", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    let totalSimulado = 1;
    const { db } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("SELECT coalesce(sum(n), 0)::int AS total")) {
        return { rows: [{ total: totalSimulado }] };
      }
      if (sqlText.includes("u.id AS c0")) {
        return {
          rows: [
            {
              c0: 1,
              c1: 13,
              c2: "Correspondencia",
              c3: "Oficio de entrada prueba 01",
              c4: "2026-02-07",
              c5: "Sí",
              c6: "No",
              c7: "Sí",
              c8: "No",
            },
          ],
        };
      }
      if (sqlText.includes("tbcorrespondencia")) {
        return {
          rows: [
            {
              id: 1,
              asunto: "Oficio de entrada prueba 01",
              fecha: "2026-02-07",
              j_tde: true,
              j_tme: false,
              j_tsol: false,
              j_tis: false,
            },
          ],
        };
      }
      if (sqlText.includes("FROM seguridad_legacy.tb0registrosrelacionados")) {
        return {
          rows: [{ id_relacion: 2, tipo_a: 5, reg_a: 1, tipo_b: 13, reg_b: 1 }],
        };
      }
      if (sqlText.includes("tbbuzonte")) {
        return {
          rows: [
            {
              id: 1,
              asunto: "Consulta buzón prueba 01",
              fecha: "2026-01-28",
              j_tde: true,
              j_tme: false,
              j_tsol: false,
              j_tis: true,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    try {
      const headers = { [CABECERA_PASE]: await firmarPase(claves) };

      const resMaster = await app.inject({
        url: "/api/relaciones/exportar.xlsx?q=termino-confidencial-prueba",
        headers,
      });
      expect(resMaster.statusCode).toBe(200);
      expect(resMaster.headers["content-type"]).toContain("spreadsheetml.sheet");
      const filasMaster = await leerHojaXlsx(resMaster.rawPayload);
      expect(filasMaster[0]).toEqual([
        "IDRegistro",
        "IDTipoRegistro",
        "Tipo",
        "Asunto",
        "Fecha",
        "TdE",
        "TME",
        "TSOL",
        "TIS",
      ]);
      expect(filasMaster[1]?.slice(0, 4)).toEqual([
        1,
        13,
        "Correspondencia",
        "Oficio de entrada prueba 01",
      ]);
      expect(filasMaster[1]?.slice(5)).toEqual(["Sí", "No", "Sí", "No"]);

      const resDetalle = await app.inject({
        url: "/api/relaciones/13/1/exportar.xlsx",
        headers,
      });
      expect(resDetalle.statusCode).toBe(200);
      const filasDetalle = await leerHojaXlsx(resDetalle.rawPayload);
      expect(filasDetalle[0]).toEqual([
        "IDRegistro",
        "IDTipoRegistro",
        "Tipo",
        "Asunto",
        "Fecha",
        "TdE",
        "TME",
        "TSOL",
        "TIS",
        "Origen",
      ]);
      expect(filasDetalle[1]?.slice(0, 4)).toEqual([
        1,
        5,
        "BUZÓN TE_Seguridad_Industrial",
        "Consulta buzón prueba 01",
      ]);
      expect(filasDetalle[1]?.slice(5)).toEqual([
        "Sí",
        "No",
        "No",
        "Sí",
        "#1 · BUZÓN TE_Seguridad_Industrial",
      ]);

      // Detail export returns 404 when record does not exist, and detail marks almacenDisponible=false when almacen is omitted
      const resDetalleSinAlmacen = await app.inject({ url: "/api/relaciones/13/1", headers });
      expect(resDetalleSinAlmacen.statusCode).toBe(200);
      expect(detalleRelacionesSchema.parse(resDetalleSinAlmacen.json()).almacenDisponible).toBe(
        false,
      );

      // Cap enforcement with MAX_FILAS_EXPORTACION
      totalSimulado = MAX_FILAS_EXPORTACION + 1;
      const resTope = await app.inject({ url: "/api/relaciones/exportar.xlsx", headers });
      expect(resTope.statusCode).toBe(400);
      expect(resTope.json()).toEqual({ error: expect.stringContaining("10.000") });

      // D106 audit check: IDs/counts only, never search terms
      const logsTexto = lineas.join("\n");
      expect(logsTexto).toContain("seguridad.relaciones.export_xlsx");
      expect(logsTexto).toContain("seguridad.relaciones_detalle.export_xlsx");
      expect(logsTexto).not.toContain("termino-confidencial-prueba");
    } finally {
      await app.close();
    }
  });
});
