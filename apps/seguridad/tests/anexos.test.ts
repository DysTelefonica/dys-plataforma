import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
} from "@dys/almacen-ficheros";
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
import { cabeceraDescarga } from "../src/server/anexos.js";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import type { Database } from "../src/server/db.js";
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

function crearKyselySimulado(
  manejador: (sqlText: string, params: readonly unknown[]) => QueryResult<unknown>,
): Kysely<Database> {
  const conexion: DatabaseConnection = {
    async executeQuery<R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> {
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
  return new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => driver,
      createIntrospector: (d) => new PostgresIntrospector(d),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
}

describe("cabeceraDescarga RFC 5987 formatting", () => {
  it("sanitizes quotes, slashes, percent and non-ASCII in ASCII fallback and encodes UTF-8 filename*", () => {
    const header = cabeceraDescarga('Informe "evaluación" (100%)\'s.pdf');
    expect(header).toContain('attachment; filename="Informe _evaluaci_n_ (100_)\'s.pdf"');
    expect(header).toContain(
      "filename*=UTF-8''Informe%20%22evaluaci%C3%B3n%22%20%28100%25%29%27s.pdf",
    );
  });

  it("strips forward slashes and backslashes from the ASCII filename fallback", () => {
    const header = cabeceraDescarga("2026/02\\sub/oficio-entrada.pdf");
    expect(header).toContain('attachment; filename="2026_02_sub_oficio-entrada.pdf"');
    expect(header).not.toMatch(/filename="[^"]*[/\\][^"]*"/);
    expect(header).toContain("filename*=UTF-8''2026%2F02%5Csub%2Foficio-entrada.pdf");
  });
});

describe("attachment & contextual help download routes with real adaptadorAnexosFs", () => {
  let dirTemp: string;
  let claves: Claves;
  let app: FastifyInstance | undefined;

  beforeEach(async () => {
    dirTemp = await mkdtemp(join(tmpdir(), "seguridad-anexos-"));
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
  });

  it("enforces 401/403 auth, 400 validation, and 503 when db or almacen is missing", async () => {
    const { logger } = crearLoggerConCaptura();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), { logger });

    expect((await app.inject({ url: "/api/registros/13/1/adjuntos/3" })).statusCode).toBe(401);
    expect(
      (await app.inject({ url: "/api/ayuda-documental/FormCorrespondencia/guia.pdf" })).statusCode,
    ).toBe(401);

    const sinPermiso = await conPase({});
    expect(
      (await app.inject({ url: "/api/registros/13/1/adjuntos/3", headers: sinPermiso })).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          url: "/api/ayuda-documental/FormCorrespondencia/guia.pdf",
          headers: sinPermiso,
        })
      ).statusCode,
    ).toBe(403);

    const headers = await conPase();
    expect((await app.inject({ url: "/api/registros/14/1/adjuntos/3", headers })).statusCode).toBe(
      400,
    );
    expect((await app.inject({ url: "/api/registros/13/1/adjuntos/0", headers })).statusCode).toBe(
      400,
    );
    expect((await app.inject({ url: "/api/registros/13/1/adjuntos/3", headers })).statusCode).toBe(
      503,
    );
    expect(
      (await app.inject({ url: "/api/ayuda-documental/FormCorrespondencia/guia.pdf", headers }))
        .statusCode,
    ).toBe(503);
  });

  it("returns 503 when db exists but almacen is unset or storage root directory is missing", async () => {
    const { logger } = crearLoggerConCaptura();
    const db = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("FROM seguridad_legacy.tb0adjuntos")) {
        return {
          rows: [{ id: 3, nombre_local: "oficio.pdf", nombre_almacen: "13_00003.pdf" }],
        };
      }
      if (sqlText.includes("FROM seguridad_legacy.tb0herramientadocayuda")) {
        return { rows: [{ formulario: "FormCorrespondencia", archivo: "guia.pdf" }] };
      }
      return { rows: [] };
    });

    // Case 1: almacen omitted
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    const headers = await conPase();
    expect((await app.inject({ url: "/api/registros/13/1/adjuntos/3", headers })).statusCode).toBe(
      503,
    );
    expect(
      (await app.inject({ url: "/api/ayuda-documental/FormCorrespondencia/guia.pdf", headers }))
        .statusCode,
    ).toBe(503);
    await app.close();

    // Case 2: almacen points to non-existent root directory (`raiz-inexistente`)
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: adaptadorAnexosFs(join(dirTemp, "carpeta-inexistente")),
    });
    const resAdj = await app.inject({ url: "/api/registros/13/1/adjuntos/3", headers });
    expect(resAdj.statusCode).toBe(503);
    expect(resAdj.body).not.toContain("carpeta-inexistente");
    expect(resAdj.body).not.toContain("13_00003.pdf");

    const resAyuda = await app.inject({
      url: "/api/ayuda-documental/FormCorrespondencia/guia.pdf",
      headers,
    });
    expect(resAyuda.statusCode).toBe(503);
    expect(resAyuda.body).not.toContain("carpeta-inexistente");
    expect(resAyuda.body).not.toContain("guia.pdf");
  });

  it("streams attachment with forced download headers, NFC fallback, and opaque audit log", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const contenidoPdf = Buffer.from("%PDF-1.4 contenido sintético de prueba\n", "utf8");
    const nombreNfc = "13_informe_\u00e9.pdf";
    const nombreNfd = "13_informe_e\u0301.pdf";
    await writeFile(join(dirTemp, "13_00003.pdf"), contenidoPdf);
    await writeFile(join(dirTemp, nombreNfc), contenidoPdf);

    const db = crearKyselySimulado((_sqlText, params) => {
      const idAdj = params[0];
      if (idAdj === 3) {
        return {
          rows: [
            {
              id: 3,
              nombre_local: "oficio evaluación 01.pdf",
              nombre_almacen: "13_00003.pdf",
            },
          ],
        };
      }
      if (idAdj === 4) {
        return {
          rows: [{ id: 4, nombre_local: null, nombre_almacen: nombreNfd }],
        };
      }
      if (idAdj === 5) {
        return {
          rows: [{ id: 5, nombre_local: "faltante.pdf", nombre_almacen: "13_99999.pdf" }],
        };
      }
      if (idAdj === 6) {
        return {
          rows: [{ id: 6, nombre_local: "malo.pdf", nombre_almacen: "../etc/passwd" }],
        };
      }
      if (idAdj === 7) {
        return {
          rows: [
            {
              id: 7,
              nombre_local: "carpeta/2026/oficio-entrada.pdf",
              nombre_almacen: "13_00003.pdf",
            },
          ],
        };
      }
      return { rows: [] };
    });

    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: adaptadorAnexosFs(dirTemp),
    });
    const headers = await conPase();

    // Happy path with nombreadjuntolocal (UTF-8 + spaces)
    const res = await app.inject({ url: "/api/registros/13/1/adjuntos/3", headers });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/octet-stream");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-length"]).toBe(String(contenidoPdf.length));
    expect(res.headers["content-disposition"]).toContain(
      'attachment; filename="oficio evaluaci_n 01.pdf"',
    );
    expect(res.headers["content-disposition"]).toContain(
      "filename*=UTF-8''oficio%20evaluaci%C3%B3n%2001.pdf",
    );
    expect(res.rawPayload).toEqual(contenidoPdf);

    // Audit log contains opaque IDs only, never filenames or temp dir paths
    const logsTexto = lineas.join("\n");
    expect(logsTexto).toContain("seguridad.adjunto.download");
    expect(logsTexto).not.toContain("oficio evaluación 01.pdf");
    expect(logsTexto).not.toContain("13_00003.pdf");
    expect(logsTexto).not.toContain(dirTemp);

    // Unicode NFC fallback + fallback to nombreadjunto when nombreadjuntolocal is null
    const resNfc = await app.inject({ url: "/api/registros/13/1/adjuntos/4", headers });
    expect(resNfc.statusCode).toBe(200);
    expect(resNfc.rawPayload).toEqual(contenidoPdf);

    // Missing DB row -> 404
    const resSinFila = await app.inject({ url: "/api/registros/13/1/adjuntos/99", headers });
    expect(resSinFila.statusCode).toBe(404);

    // Missing file on disk -> 404 without path/filename leakage
    const resSinFichero = await app.inject({ url: "/api/registros/13/1/adjuntos/5", headers });
    expect(resSinFichero.statusCode).toBe(404);
    expect(resSinFichero.body).not.toContain("13_99999.pdf");
    expect(resSinFichero.body).not.toContain(dirTemp);

    // Traversal key in DB -> 404 without path/filename leakage
    const resTraversal = await app.inject({ url: "/api/registros/13/1/adjuntos/6", headers });
    expect(resTraversal.statusCode).toBe(404);
    expect(resTraversal.body).not.toContain("passwd");
    expect(resTraversal.body).not.toContain(dirTemp);

    // Slash-containing nombreadjuntolocal is sanitized in ASCII Content-Disposition fallback
    const resSlash = await app.inject({ url: "/api/registros/13/1/adjuntos/7", headers });
    expect(resSlash.statusCode).toBe(200);
    expect(resSlash.headers["content-disposition"]).toContain(
      'attachment; filename="carpeta_2026_oficio-entrada.pdf"',
    );
    expect(resSlash.headers["content-disposition"]).not.toMatch(/filename="[^"]*\/[^"]*"/);
  });

  it("streams contextual help doc from `documentos de ayuda/` with opaque audit log", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const contenidoAyuda = Buffer.from("Guía contextual sintética\n", "utf8");
    await mkdir(join(dirTemp, "documentos de ayuda"), { recursive: true });
    await writeFile(
      join(dirTemp, "documentos de ayuda", "guia-correspondencia-prueba.pdf"),
      contenidoAyuda,
    );

    const db = crearKyselySimulado((_sqlText, params) => {
      const form = String(params[0] ?? "").toLowerCase();
      const archivo = String(params[1] ?? "");
      if (form === "formcorrespondencia" && archivo === "guia-correspondencia-prueba.pdf") {
        return {
          rows: [
            {
              formulario: "FormCorrespondencia",
              archivo: "guia-correspondencia-prueba.pdf",
            },
          ],
        };
      }
      return { rows: [] };
    });

    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: adaptadorAnexosFs(dirTemp),
    });
    const headers = await conPase();

    // Case-insensitive formulario lookup succeeds
    const res = await app.inject({
      url: "/api/ayuda-documental/formcorrespondencia/guia-correspondencia-prueba.pdf",
      headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/octet-stream");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-length"]).toBe(String(contenidoAyuda.length));
    expect(res.headers["content-disposition"]).toContain(
      'attachment; filename="guia-correspondencia-prueba.pdf"',
    );
    expect(res.rawPayload).toEqual(contenidoAyuda);

    const logsTexto = lineas.join("\n");
    expect(logsTexto).toContain("seguridad.ayuda_documental.download");
    expect(logsTexto).not.toContain("guia-correspondencia-prueba.pdf");
    expect(logsTexto).not.toContain("documentos de ayuda");
    expect(logsTexto).not.toContain(dirTemp);

    // Unknown file -> 404 without leakage
    const res404 = await app.inject({
      url: "/api/ayuda-documental/FormCorrespondencia/no-existe.pdf",
      headers,
    });
    expect(res404.statusCode).toBe(404);
    expect(res404.body).not.toContain("no-existe.pdf");
  });

  it("maps storage error-lectura to 502 without leaking filenames or paths", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const db = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("FROM seguridad_legacy.tb0adjuntos")) {
        return {
          rows: [{ id: 3, nombre_local: "secreto.pdf", nombre_almacen: "13_00003.pdf" }],
        };
      }
      if (sqlText.includes("FROM seguridad_legacy.tb0herramientadocayuda")) {
        return { rows: [{ formulario: "FormENS", archivo: "guia-ens-prueba.pdf" }] };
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
        throw new ErrorAlmacenAnexos("error-lectura", "I/O error");
      },
      borrar: async () => {
        throw new Error("not used");
      },
      existe: async () => false,
    };

    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: almacenFallo,
    });
    const headers = await conPase();

    const resAdj = await app.inject({ url: "/api/registros/13/1/adjuntos/3", headers });
    expect(resAdj.statusCode).toBe(502);
    expect(resAdj.body).not.toContain("secreto.pdf");
    expect(resAdj.body).not.toContain("13_00003.pdf");

    const resAyuda = await app.inject({
      url: "/api/ayuda-documental/FormENS/guia-ens-prueba.pdf",
      headers,
    });
    expect(resAyuda.statusCode).toBe(502);
    expect(resAyuda.body).not.toContain("guia-ens-prueba.pdf");

    const logsTexto = lineas.join("\n");
    expect(logsTexto).not.toContain("secreto.pdf");
    expect(logsTexto).not.toContain("guia-ens-prueba.pdf");
  });
});
