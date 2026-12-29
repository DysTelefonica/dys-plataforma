import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
} from "@dys/almacen-ficheros";
import { createLogger } from "@dys/registro";
import ExcelJS from "exceljs";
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
import { respuestaInalcanzablesSchema } from "../src/shared/inalcanzables.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const MISMO_SITIO = { "sec-fetch-site": "same-origin" };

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

describe("on-demand unreachable attachments check & export with real adaptadorAnexosFs", () => {
  let dirTemp: string;
  let claves: Claves;
  let app: FastifyInstance | undefined;

  beforeEach(async () => {
    dirTemp = await mkdtemp(join(tmpdir(), "seguridad-inalcanzables-"));
    claves = await crearClaves();
  });

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
    await rm(dirTemp, { recursive: true, force: true });
  });

  const conPase = async (permisos: Record<string, boolean> = { EsUsuarioTecnico: true }) => ({
    [CABECERA_PASE]: await firmarPase(claves, permisos),
    ...MISMO_SITIO,
  });

  it("enforces 401/403 auth and 503 when db or almacen is missing", async () => {
    const { logger } = crearLoggerConCaptura();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), { logger });

    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/anexos-inalcanzables/comprobar",
          headers: MISMO_SITIO,
        })
      ).statusCode,
    ).toBe(401);
    expect((await app.inject({ url: "/api/anexos-inalcanzables/exportar.xlsx" })).statusCode).toBe(
      401,
    );

    const sinPermiso = await conPase({});
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/anexos-inalcanzables/comprobar",
          headers: sinPermiso,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          url: "/api/anexos-inalcanzables/exportar.xlsx",
          headers: sinPermiso,
        })
      ).statusCode,
    ).toBe(403);

    const headers = await conPase();
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/anexos-inalcanzables/comprobar",
          headers,
        })
      ).statusCode,
    ).toBe(503);
    expect(
      (await app.inject({ url: "/api/anexos-inalcanzables/exportar.xlsx", headers })).statusCode,
    ).toBe(503);
  });

  it("fails closed with 503 when almacen is unset or storage root directory does not exist (never misreporting as unreachable)", async () => {
    const { logger } = crearLoggerConCaptura();
    const { db } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("FROM seguridad_legacy.tb0adjuntos")) {
        return {
          rows: [
            {
              id_adjunto: 1,
              id_tipo: 13,
              id_registro: 1,
              nombre_local: "oficio.pdf",
              nombre_almacen: "13_00001.pdf",
              fecha_adjunto: "2026-02-07",
              encriptado: false,
            },
          ],
        };
      }
      return { rows: [] };
    });

    // Case 1: almacen omitted
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    const headers = await conPase();
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/anexos-inalcanzables/comprobar",
          headers,
        })
      ).statusCode,
    ).toBe(503);
    expect(
      (await app.inject({ url: "/api/anexos-inalcanzables/exportar.xlsx", headers })).statusCode,
    ).toBe(503);
    await app.close();

    // Case 2: almacen points to non-existent root directory (`raiz-inexistente`)
    const rutaAusente = join(dirTemp, "carpeta-no-montada");
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: adaptadorAnexosFs(rutaAusente),
    });

    const resComprobar = await app.inject({
      method: "POST",
      url: "/api/anexos-inalcanzables/comprobar",
      headers,
    });
    expect(resComprobar.statusCode).toBe(503);
    expect(resComprobar.body).not.toContain("carpeta-no-montada");
    expect(resComprobar.body).not.toContain("13_00001.pdf");

    const resExportar = await app.inject({
      url: "/api/anexos-inalcanzables/exportar.xlsx",
      headers,
    });
    expect(resExportar.statusCode).toBe(503);
    expect(resExportar.body).not.toContain("carpeta-no-montada");
    await app.close();

    // Case 3: fail-closed root probe even when tb0adjuntos has 0 rows and root is missing
    const { db: dbVacia } = crearKyselySimulado(() => ({ rows: [] }));
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db: dbVacia,
      almacen: adaptadorAnexosFs(rutaAusente),
    });
    const resVacia = await app.inject({
      method: "POST",
      url: "/api/anexos-inalcanzables/comprobar",
      headers,
    });
    expect(resVacia.statusCode).toBe(503);

    // Cross-site POST is blocked by exigirMismoOrigen
    const resCrossSite = await app.inject({
      method: "POST",
      url: "/api/anexos-inalcanzables/comprobar",
      headers: {
        [CABECERA_PASE]: await firmarPase(claves),
        "sec-fetch-site": "cross-site",
      },
    });
    expect(resCrossSite.statusCode).toBe(403);
  });

  it("maps storage error-lectura to 502 without leaking filenames or paths", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const { db } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("FROM seguridad_legacy.tb0adjuntos")) {
        return {
          rows: [
            {
              id_adjunto: 1,
              id_tipo: 13,
              id_registro: 1,
              nombre_local: "confidencial-prueba.pdf",
              nombre_almacen: "13_00001.pdf",
              fecha_adjunto: "2026-02-07",
              encriptado: true,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const almacenFallo: PuertoAlmacenAnexos = {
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
      existe: async () => {
        throw new ErrorAlmacenAnexos("error-lectura", "Simulated I/O failure");
      },
    };

    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: almacenFallo,
    });
    const headers = await conPase();

    const res = await app.inject({
      method: "POST",
      url: "/api/anexos-inalcanzables/comprobar",
      headers,
    });
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain("confidencial-prueba.pdf");
    expect(res.body).not.toContain("13_00001.pdf");

    const resExp = await app.inject({
      url: "/api/anexos-inalcanzables/exportar.xlsx",
      headers,
    });
    expect(resExp.statusCode).toBe(502);

    const logsTexto = lineas.join("\n");
    expect(logsTexto).not.toContain("confidencial-prueba.pdf");
    expect(logsTexto).not.toContain("13_00001.pdf");
  });

  it("classifies accessible, NFC-fallback, missing, empty, invalid-key and orphaned attachments and exports safe 9-col Excel", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const nombreNfc = "13_informe_\u00e9.pdf";
    const nombreNfd = "13_informe_e\u0301.pdf";
    await writeFile(join(dirTemp, "01_00001.pdf"), Buffer.from("ok", "utf8"));
    await writeFile(join(dirTemp, nombreNfc), Buffer.from("ok-nfc", "utf8"));

    const { db } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("FROM seguridad_legacy.tb0adjuntos")) {
        return {
          rows: [
            // 1: accessible directly
            {
              id_adjunto: 1,
              id_tipo: 1,
              id_registro: 1,
              nombre_local: "integracion-01.pdf",
              nombre_almacen: "01_00001.pdf",
              fecha_adjunto: "2026-01-10",
              encriptado: false,
            },
            // 2: accessible via Unicode NFC fallback
            {
              id_adjunto: 2,
              id_tipo: 13,
              id_registro: 1,
              nombre_local: "informe-acento.pdf",
              nombre_almacen: nombreNfd,
              fecha_adjunto: "2026-02-07",
              encriptado: false,
            },
            // 3: missing file on disk with valid parent record
            {
              id_adjunto: 3,
              id_tipo: 13,
              id_registro: 1,
              nombre_local: "oficio-ausente.pdf",
              nombre_almacen: "13_99999.pdf",
              fecha_adjunto: "2026-02-07",
              encriptado: true,
            },
            // 4: empty/null nombreadjunto
            {
              id_adjunto: 4,
              id_tipo: 21,
              id_registro: 1,
              nombre_local: "sin-codigo.pdf",
              nombre_almacen: null,
              fecha_adjunto: "2026-02-14",
              encriptado: false,
            },
            // 5: traversal invalid key (`clave-invalida`) + orphaned parent record (id 888 missing)
            {
              id_adjunto: 5,
              id_tipo: 21,
              id_registro: 888,
              nombre_local: "invalido.pdf",
              nombre_almacen: "../etc/passwd",
              fecha_adjunto: "2026-02-15",
              encriptado: false,
            },
            // 6: orphaned uncertified type (idTipo = 99)
            {
              id_adjunto: 6,
              id_tipo: 99,
              id_registro: 7,
              nombre_local: "tipo-desconocido.pdf",
              nombre_almacen: "99_00007.pdf",
              fecha_adjunto: "2026-02-16",
              encriptado: false,
            },
          ],
        };
      }
      if (sqlText.includes("tbcorrespondencia")) {
        return { rows: [{ id: 1, asunto: "Oficio de entrada prueba 01" }] };
      }
      if (sqlText.includes("tbensserviciostelefonica")) {
        // Parent id=1 exists, id=888 is intentionally missing (orphaned)
        return { rows: [{ id: 1, asunto: "Evaluación ENS servicio prueba 01" }] };
      }
      return { rows: [] };
    });

    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: adaptadorAnexosFs(dirTemp),
    });
    const headers = await conPase();

    const res = await app.inject({
      method: "POST",
      url: "/api/anexos-inalcanzables/comprobar",
      headers,
    });
    expect(res.statusCode).toBe(200);
    const cuerpo = respuestaInalcanzablesSchema.parse(res.json());
    expect(cuerpo.totalRevisados).toBe(6);
    expect(cuerpo.totalAccesibles).toBe(2);
    expect(cuerpo.totalInalcanzables).toBe(4);
    expect(cuerpo.elementos).toEqual([
      {
        idAdjunto: 3,
        idTipo: 13,
        tipoAlias: "Correspondencia",
        tabla: "tbcorrespondencia",
        idRegistro: 1,
        asunto: "Oficio de entrada prueba 01",
        nombreLocal: "oficio-ausente.pdf",
        nombreAlmacen: "13_99999.pdf",
        fechaAdjunto: "2026-02-07",
        encriptado: true,
        motivo: "no-encontrado",
      },
      {
        idAdjunto: 4,
        idTipo: 21,
        tipoAlias: "ENS",
        tabla: "tbensserviciostelefonica",
        idRegistro: 1,
        asunto: "Evaluación ENS servicio prueba 01",
        nombreLocal: "sin-codigo.pdf",
        nombreAlmacen: null,
        fechaAdjunto: "2026-02-14",
        encriptado: false,
        motivo: "sin-nombre",
      },
      {
        idAdjunto: 5,
        idTipo: 21,
        tipoAlias: "ENS",
        tabla: "tbensserviciostelefonica",
        idRegistro: 888,
        asunto: null,
        nombreLocal: "invalido.pdf",
        nombreAlmacen: "../etc/passwd",
        fechaAdjunto: "2026-02-15",
        encriptado: false,
        motivo: "clave-invalida",
      },
      {
        idAdjunto: 6,
        idTipo: 99,
        tipoAlias: "Tipo #99",
        tabla: "desconocida",
        idRegistro: 7,
        asunto: null,
        nombreLocal: "tipo-desconocido.pdf",
        nombreAlmacen: "99_00007.pdf",
        fechaAdjunto: "2026-02-16",
        encriptado: false,
        motivo: "no-encontrado",
      },
    ]);

    // Excel export: 9 columns, col 2 (IDRegistro) intact, NEVER exposes server filesystem root dirTemp
    const resExp = await app.inject({
      url: "/api/anexos-inalcanzables/exportar.xlsx",
      headers,
    });
    expect(resExp.statusCode).toBe(200);
    expect(resExp.headers["content-type"]).toContain("spreadsheetml.sheet");
    const filas = await leerHojaXlsx(resExp.rawPayload);
    expect(filas[0]).toEqual([
      "NombreTabla",
      "IDRegistro",
      "Tipo",
      "IDAdjunto",
      "NombreAdjuntoLocal",
      "CodigoAlmacen",
      "FechaAdjunto",
      "Cifrado",
      "Motivo",
    ]);
    expect(filas).toHaveLength(5);
    expect(filas[1]?.slice(0, 6)).toEqual([
      "tbcorrespondencia",
      1,
      "Correspondencia",
      3,
      "oficio-ausente.pdf",
      "13_99999.pdf",
    ]);
    expect(filas[1]?.[7]).toBe("Sí");
    expect(filas[1]?.[8]).toBe("Archivo no encontrado en el almacén");

    // Verify zero server root path leakage in Excel cells and audit logs
    const textoExcel = JSON.stringify(filas);
    expect(textoExcel).not.toContain(dirTemp);
    expect(textoExcel).not.toContain("seguridad-inalcanzables-");

    const logsTexto = lineas.join("\n");
    expect(logsTexto).toContain("seguridad.anexos_inalcanzables.check");
    expect(logsTexto).toContain("seguridad.anexos_inalcanzables.export_xlsx");
    expect(logsTexto).not.toContain("oficio-ausente.pdf");
    expect(logsTexto).not.toContain("13_99999.pdf");
    expect(logsTexto).not.toContain(dirTemp);
  });

  it("never triggers unreachable check or storage calls on /api/me", async () => {
    const { logger } = crearLoggerConCaptura();
    let existeLlamadas = 0;
    const { db, consultas } = crearKyselySimulado(() => ({ rows: [] }));
    const almacenEspia: PuertoAlmacenAnexos = {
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
      existe: async () => {
        existeLlamadas += 1;
        return false;
      },
    };

    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: almacenEspia,
    });
    const headers = await conPase();
    const res = await app.inject({ url: "/api/me", headers });
    expect(res.statusCode).toBe(200);
    expect(existeLlamadas).toBe(0);
    expect(consultas).toHaveLength(0);
  });
});
