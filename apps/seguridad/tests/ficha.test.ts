import type { PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import {
  type CompiledQuery,
  type DatabaseConnection,
  type Driver,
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
import { fichaRegistroSchema, paramsFichaRegistroSchema } from "../src/shared/ficha.js";
import { IDS_TIPOS_CERTIFICADOS } from "../src/shared/tipos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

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

describe("paramsFichaRegistroSchema allowlist validation", () => {
  it("accepts all 21 certified type IDs with positive integer record IDs", () => {
    for (const idTipo of IDS_TIPOS_CERTIFICADOS) {
      const parsed = paramsFichaRegistroSchema.safeParse({ idTipo: String(idTipo), id: "1" });
      expect(parsed.success, `type ${idTipo}`).toBe(true);
    }
  });

  it("rejects non-existent type ID 14, invalid types, and non-positive or overflow IDs", () => {
    expect(paramsFichaRegistroSchema.safeParse({ idTipo: "14", id: "1" }).success).toBe(false);
    expect(paramsFichaRegistroSchema.safeParse({ idTipo: "0", id: "1" }).success).toBe(false);
    expect(paramsFichaRegistroSchema.safeParse({ idTipo: "23", id: "1" }).success).toBe(false);
    expect(paramsFichaRegistroSchema.safeParse({ idTipo: "13", id: "0" }).success).toBe(false);
    expect(paramsFichaRegistroSchema.safeParse({ idTipo: "13", id: "-1" }).success).toBe(false);
    expect(paramsFichaRegistroSchema.safeParse({ idTipo: "13", id: "abc" }).success).toBe(false);
    expect(paramsFichaRegistroSchema.safeParse({ idTipo: "13", id: "9999999999" }).success).toBe(
      false,
    );
  });
});

describe("GET /api/registros/:idTipo/:id without DB (auth, validation, 503)", () => {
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

  it("rejects unauthenticated requests with 401 and unauthorized users with 403", async () => {
    const sinPase = await app.inject({ url: "/api/registros/13/1" });
    expect(sinPase.statusCode).toBe(401);

    const sinPermiso = await app.inject({ url: "/api/registros/13/1", headers: await conPase({}) });
    expect(sinPermiso.statusCode).toBe(403);
  });

  it.each([
    "/api/registros/14/1",
    "/api/registros/99/1",
    "/api/registros/13/0",
    "/api/registros/13/abc",
  ])("returns 400 for invalid path parameters on %s before touching DB", async (url) => {
    const res = await app.inject({ url, headers: await conPase() });
    expect(res.statusCode).toBe(400);
  });

  it("returns 503 when db is absent", async () => {
    const res = await app.inject({ url: "/api/registros/13/1", headers: await conPase() });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: expect.stringContaining("base de datos") });
  });
});

describe("GET /api/registros/:idTipo/:id with simulated DB", () => {
  let claves: Claves;

  beforeEach(async () => {
    claves = await crearClaves();
  });

  it("returns 404 when the record does not exist", async () => {
    const { db } = crearKyselySimulado(() => ({ rows: [] }));
    const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    try {
      const headers = { [CABECERA_PASE]: await firmarPase(claves) };
      const res = await app.inject({ url: "/api/registros/13/999", headers });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: "No se ha encontrado el registro." });
    } finally {
      await app.close();
    }
  });

  it("returns typed fields, encrypted attachments, bidirectional relations, and deduplicated help docs", async () => {
    const { db, consultas } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("tbcorrespondencia")) {
        return {
          rows: [
            {
              id: 1,
              asunto: "Oficio de entrada prueba 01",
              fecha: "2026-02-07",
              fecha_registro: "2026-02-07",
              usuario_registra: "Persona Prueba01",
              notas: "Nota multilínea\nsegunda línea.",
              j_tde: true,
              j_tme: false,
              j_tsol: true,
              j_tis: false,
              extra_0: "Entrada",
              extra_1: "COR-PRUEBA-001",
              extra_2: "Organismo Prueba A",
              extra_3: "Seguridad Prueba",
              extra_4: "ASI-COR-001",
              extra_5: "Correo Postal",
              extra_6: null,
              extra_7: "Carpeta Prueba 01",
              extra_8: "Digital",
            },
          ],
        };
      }
      if (sqlText.includes("FROM seguridad_legacy.tb0tiporegistros")) {
        return {
          rows: [
            {
              tiporegistro: "Correspondencia",
              aliastiporegistro: "Correspondencia",
              nombreformulario: "FrmCorrespondenciaLegacy",
            },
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
      if (sqlText.includes("FROM seguridad_legacy.tb0registrosrelacionados")) {
        return {
          rows: [
            { id_relacion: 2, tipo_a: 5, reg_a: 1, tipo_b: 13, reg_b: 1 },
            { id_relacion: 5, tipo_a: 13, reg_a: 1, tipo_b: 20, reg_b: 2 },
          ],
        };
      }
      if (sqlText.includes("FROM seguridad_legacy.tb0herramientadocayuda")) {
        return {
          rows: [
            { formulario: "FormCorrespondencia", archivo: "guia-correspondencia-prueba.pdf" },
            { formulario: "FrmCorrespondenciaLegacy", archivo: "guia-correspondencia-prueba.pdf" },
            { formulario: "FormCorrespondencia", archivo: "anexo-correspondencia-prueba.pdf" },
          ],
        };
      }
      if (sqlText.includes("tbbuzonte")) {
        return {
          rows: [{ id: 1, asunto: "Consulta buzón prueba 01", fecha: "2026-01-28" }],
        };
      }
      if (sqlText.includes("tbplanesseguridad")) {
        return {
          rows: [{ id: 2, asunto: "Procedimiento gestión prueba 02", fecha: "2026-03-15" }],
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
      const res = await app.inject({ url: "/api/registros/13/1", headers });
      expect(res.statusCode).toBe(200);
      const ficha = fichaRegistroSchema.parse(res.json());

      expect(ficha.id).toBe(1);
      expect(ficha.idTipo).toBe(13);
      expect(ficha.tipoNombre).toBe("Correspondencia");
      expect(ficha.almacenDisponible).toBe(true);
      expect(ficha.juridicas).toEqual({ tde: true, tme: false, tsol: true, tis: false });
      expect(ficha.camposEspecificos).toHaveLength(9);
      expect(ficha.adjuntos).toEqual([
        {
          id: 3,
          nombreLocal: "oficio-entrada-01.pdf",
          nombreAlmacen: "13_00003.pdf",
          fecha: "2026-02-07",
          encriptado: true,
        },
      ]);
      expect(ficha.relaciones).toEqual([
        {
          idRelacion: 2,
          idTipo: 5,
          tipoAlias: "Buzón TE",
          idRegistro: 1,
          asunto: "Consulta buzón prueba 01",
          fecha: "2026-01-28",
          direccion: "destino",
        },
        {
          idRelacion: 5,
          idTipo: 20,
          tipoAlias: "Planes",
          idRegistro: 2,
          asunto: "Procedimiento gestión prueba 02",
          fecha: "2026-03-15",
          direccion: "origen",
        },
      ]);
      // Deduplicated across DB form name and canonical form name
      expect(ficha.documentosAyuda).toEqual([
        { formulario: "FormCorrespondencia", archivo: "guia-correspondencia-prueba.pdf" },
        { formulario: "FormCorrespondencia", archivo: "anexo-correspondencia-prueba.pdf" },
      ]);

      // Verify help query matched BOTH tb0tiporegistros.nombreformulario and canonical nombreFormulario
      const ayudaQuery = consultas.find((q) =>
        q.sql.includes("FROM seguridad_legacy.tb0herramientadocayuda"),
      );
      expect(ayudaQuery?.parameters[0]).toEqual([
        "frmcorrespondencialegacy",
        "formcorrespondencia",
      ]);
    } finally {
      await app.close();
    }
  });

  it("queries certified extra columns for types 3, 18, and 20 and reports almacenDisponible=false when unset", async () => {
    const { db, consultas } = crearKyselySimulado((sqlText) => {
      if (
        sqlText.includes("tbplanesseguridad") ||
        sqlText.includes("tbcertificados") ||
        sqlText.includes("tbmatclasificadorecibotransporte")
      ) {
        return {
          rows: [
            {
              id: 1,
              asunto: "Registro prueba",
              fecha: "2026-02-13",
              fecha_registro: "2026-02-13",
              usuario_registra: "Persona Prueba01",
              notas: null,
              j_tde: true,
              j_tme: false,
              j_tsol: false,
              j_tis: false,
              extra_0: "REF-001",
              extra_1: "Remitente Prueba",
              extra_2: "Destinatario Prueba",
              extra_3: "EXP-001",
              extra_4: "Confidencial",
              extra_5: "Digital",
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

      const res20 = await app.inject({ url: "/api/registros/20/1", headers });
      expect(res20.statusCode).toBe(200);
      const ficha20 = fichaRegistroSchema.parse(res20.json());
      expect(ficha20.almacenDisponible).toBe(false);
      expect(ficha20.camposEspecificos.map((c) => c.columna)).toContain("referenciaplanseguridad");

      const res18 = await app.inject({ url: "/api/registros/18/1", headers });
      expect(res18.statusCode).toBe(200);
      const ficha18 = fichaRegistroSchema.parse(res18.json());
      expect(ficha18.camposEspecificos.map((c) => c.columna)).toContain("referenciacertificado");

      const res3 = await app.inject({ url: "/api/registros/3/1", headers });
      expect(res3.statusCode).toBe(200);
      const ficha3 = fichaRegistroSchema.parse(res3.json());
      expect(ficha3.camposEspecificos.map((c) => c.columna)).toContain(
        "remitentematclasificadorecibotransporte",
      );

      expect(consultas.some((q) => q.sql.includes('"referenciaplanseguridad"'))).toBe(true);
      expect(consultas.some((q) => q.sql.includes('"referenciacertificado"'))).toBe(true);
      expect(
        consultas.some((q) => q.sql.includes('"remitentematclasificadorecibotransporte"')),
      ).toBe(true);
    } finally {
      await app.close();
    }
  });
});
