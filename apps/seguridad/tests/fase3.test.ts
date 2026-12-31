import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
  tramosDeClave,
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import type { Database } from "../src/server/db.js";
import { CABECERA_CONFIRMAR_ACTUAR } from "../src/shared/escritura.js";
import {
  CABECERA_NOMBRE_ADJUNTO,
  CODIGO_ADJUNTO_DUPLICADO,
  CODIGO_RELACION_DUPLICADA,
  construirClaveAdjunto,
  MAX_BYTES_ADJUNTO,
  sanearNombreLocalAdjunto,
} from "../src/shared/fase3.js";
import { adjuntoFichaSchema, relacionFichaSchema } from "../src/shared/ficha.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const MISMO_ORIGEN = { "sec-fetch-site": "same-origin" };
const ORIGEN_CRUZADO = { "sec-fetch-site": "cross-site" };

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
  opciones?: { fallarCommit?: boolean },
): {
  db: Kysely<Database>;
  consultas: CompiledQuery[];
  auditoria: Record<string, unknown>[];
  rollbacks: number;
  getRollbacks: () => number;
} {
  const consultas: CompiledQuery[] = [];
  const auditoria: Record<string, unknown>[] = [];
  let rollbacks = 0;

  const conexion: DatabaseConnection = {
    async executeQuery<R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> {
      consultas.push(compiledQuery);
      if (compiledQuery.sql.startsWith('insert into "seguridad"."auditoria"')) {
        const colsMatch = /\(([^)]+)\)/.exec(compiledQuery.sql)?.[1] ?? "";
        const cols = colsMatch.split(", ").map((c) => c.replaceAll('"', ""));
        auditoria.push(Object.fromEntries(cols.map((c, i) => [c, compiledQuery.parameters[i]])));
        return { rows: [] } as QueryResult<R>;
      }
      // An upload takes the identity before inserting: here, the one its simulated insert returns.
      if (compiledQuery.sql.includes("nextval(")) {
        return manejador("INSERT INTO seguridad_legacy.tb0adjuntos", []) as QueryResult<R>;
      }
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
    async commitTransaction() {
      if (opciones?.fallarCommit) {
        throw new Error("Simulated DB commit failure");
      }
    },
    async rollbackTransaction() {
      rollbacks += 1;
    },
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
  return { db, consultas, auditoria, rollbacks, getRollbacks: () => rollbacks };
}

describe("Phase-3 shared helpers (sanearNombreLocalAdjunto & construirClaveAdjunto)", () => {
  it("trims and normalizes valid filenames to NFC and rejects unsafe names", () => {
    expect(sanearNombreLocalAdjunto("  Informe evaluacio\u0301n 01.pdf  ")).toEqual({
      ok: true,
      nombre: "Informe evaluaci\u00f3n 01.pdf",
    });

    for (const invalido of [
      "",
      "   ",
      ".",
      "..",
      "../secreto.pdf",
      "sub/archivo.pdf",
      "sub\\archivo.pdf",
      "archivo\0.pdf",
      "archivo\nmalo.pdf",
      "archivo\rmalo.pdf",
      "archivo\tmalo.pdf",
      "archivo\x7f.pdf",
      `${"a".repeat(252)}.pdf`,
    ]) {
      expect(
        sanearNombreLocalAdjunto(invalido).ok,
        `expected rejection for ${JSON.stringify(invalido)}`,
      ).toBe(false);
    }

    expect(sanearNombreLocalAdjunto(`${"a".repeat(251)}.pdf`).ok).toBe(true);
  });

  it("builds canonical keys accepted by tramosDeClave across extensions and edge cases", () => {
    const casos: [number, number, string, string][] = [
      [1, 5, "Solicitud.PDF", "01_00005.PDF"],
      [13, 12, "Informe evaluación 2026.XLSX", "13_00012.XLSX"],
      [22, 123456, "normativa.tar.gz", "22_123456.gz"],
      [5, 7, "sin-extension", "05_00007"],
      [5, 8, "terminado-en-punto.", "05_00008"],
      [5, 9, ".oculto", "05_00009.oculto"],
      [5, 10, "archivo.p\u00e9f", "05_00010.p\u00e9f"],
      [5, 11, "archivo.ext con espacio", "05_00011.ext con espacio"],
      [5, 12, "archivo.ext;rara", "05_00012.ext;rara"],
      [5, 13, `archivo.${"a".repeat(17)}`, `05_00013.${"a".repeat(17)}`],
    ];

    for (const [idTipo, idAdjunto, nombre, esperado] of casos) {
      const clave = construirClaveAdjunto(idTipo, idAdjunto, nombre);
      expect(clave).toBe(esperado);
      expect(() => tramosDeClave(clave)).not.toThrow();
    }
    // Kept as it is even if the storage does not admit it: the upload says so instead of changing it.
    expect(construirClaveAdjunto(5, 14, "archivo.a:b")).toBe("05_00014.a:b");
  });
});

describe("Phase-3 relations write routes", () => {
  let claves: Claves;

  beforeEach(async () => {
    claves = await crearClaves();
  });

  it("validates auth, CSRF, params, self-relation, and 503 without DB", async () => {
    const { logger } = crearLoggerConCaptura();
    const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
    });
    try {
      const pase = await firmarPase(claves);
      const headers = { [CABECERA_PASE]: pase, ...MISMO_ORIGEN };

      // 401 without pass
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/registros/13/1/relaciones",
            headers: MISMO_ORIGEN,
            payload: { idTipoDestino: 5, idRegistroDestino: 1 },
          })
        ).statusCode,
      ).toBe(401);

      // 403 CSRF cross-origin
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/registros/13/1/relaciones",
            headers: { [CABECERA_PASE]: pase, ...ORIGEN_CRUZADO },
            payload: { idTipoDestino: 5, idRegistroDestino: 1 },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await app.inject({
            method: "DELETE",
            url: "/api/registros/13/1/relaciones/2",
            headers: { [CABECERA_PASE]: pase, ...ORIGEN_CRUZADO },
          })
        ).statusCode,
      ).toBe(403);

      // 400 invalid params / body / self-relation
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/registros/14/1/relaciones",
            headers,
            payload: { idTipoDestino: 5, idRegistroDestino: 1 },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/registros/13/1/relaciones",
            headers,
            payload: { idTipoDestino: 14, idRegistroDestino: 1 },
          })
        ).statusCode,
      ).toBe(400);
      const resSelf = await app.inject({
        method: "POST",
        url: "/api/registros/13/1/relaciones",
        headers,
        payload: { idTipoDestino: 13, idRegistroDestino: 1 },
      });
      expect(resSelf.statusCode).toBe(400);
      expect(resSelf.json()).toEqual({
        error: "No se puede relacionar un registro consigo mismo.",
      });

      expect(
        (
          await app.inject({
            method: "DELETE",
            url: "/api/registros/13/1/relaciones/0",
            headers,
          })
        ).statusCode,
      ).toBe(400);

      // 503 without DB
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/registros/13/1/relaciones",
            headers,
            payload: { idTipoDestino: 5, idRegistroDestino: 1 },
          })
        ).statusCode,
      ).toBe(503);
      expect(
        (
          await app.inject({
            method: "DELETE",
            url: "/api/registros/13/1/relaciones/2",
            headers,
          })
        ).statusCode,
      ).toBe(503);
    } finally {
      await app.close();
    }
  });

  it("handles 404 missing endpoints, 409 bidirectional duplicates, 201 create, 204/404 delete, impersonation and D106 audit", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const estado = {
      origenExiste: true,
      destinoExiste: true,
      duplicada: false,
      borrarExiste: true,
    };

    const { db, auditoria } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("tbcorrespondencia")) {
        return { rows: estado.origenExiste ? [{ id: 1 }] : [] };
      }
      if (sqlText.includes("tbbuzonte")) {
        return {
          rows: estado.destinoExiste
            ? [{ id: 2, asunto: "Asunto secreto buzón", fecha: "2026-03-01" }]
            : [],
        };
      }
      if (sqlText.includes("SELECT idregistrorelacion::int AS id")) {
        return { rows: estado.duplicada ? [{ id: 9 }] : [] };
      }
      if (sqlText.includes("INSERT INTO seguridad_legacy.tb0registrosrelacionados")) {
        return { rows: [{ id: 44 }] };
      }
      if (sqlText.includes("DELETE FROM seguridad_legacy.tb0registrosrelacionados")) {
        return { rows: estado.borrarExiste ? [{ id: 44 }] : [] };
      }
      return { rows: [] };
    });

    const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    try {
      const headers = { [CABECERA_PASE]: await firmarPase(claves), ...MISMO_ORIGEN };

      // 404 missing origin
      estado.origenExiste = false;
      const resNoOrigen = await app.inject({
        method: "POST",
        url: "/api/registros/13/1/relaciones",
        headers,
        payload: { idTipoDestino: 5, idRegistroDestino: 2 },
      });
      expect(resNoOrigen.statusCode).toBe(404);
      expect(resNoOrigen.json()).toEqual({ error: "No se ha encontrado el registro de origen." });

      // 404 missing destination
      estado.origenExiste = true;
      estado.destinoExiste = false;
      const resNoDest = await app.inject({
        method: "POST",
        url: "/api/registros/13/1/relaciones",
        headers,
        payload: { idTipoDestino: 5, idRegistroDestino: 2 },
      });
      expect(resNoDest.statusCode).toBe(404);
      expect(resNoDest.json()).toEqual({ error: "No se ha encontrado el registro de destino." });

      // 409 duplicate
      estado.destinoExiste = true;
      estado.duplicada = true;
      const resDup = await app.inject({
        method: "POST",
        url: "/api/registros/13/1/relaciones",
        headers,
        payload: { idTipoDestino: 5, idRegistroDestino: 2 },
      });
      expect(resDup.statusCode).toBe(409);
      expect(resDup.json()).toEqual({
        error: "Estos dos registros ya están relacionados.",
        codigo: CODIGO_RELACION_DUPLICADA,
      });

      // 201 create + D106 opaque audit
      estado.duplicada = false;
      const resCreate = await app.inject({
        method: "POST",
        url: "/api/registros/13/1/relaciones",
        headers,
        payload: { idTipoDestino: 5, idRegistroDestino: 2 },
      });
      expect(resCreate.statusCode).toBe(201);
      expect(relacionFichaSchema.parse(resCreate.json())).toEqual({
        idRelacion: 44,
        idTipo: 5,
        tipoAlias: "Buzón TE",
        idRegistro: 2,
        asunto: "Asunto secreto buzón",
        fecha: "2026-03-01",
        direccion: "origen",
      });

      // 204 delete + 404 missing delete
      const resDel = await app.inject({
        method: "DELETE",
        url: "/api/registros/13/1/relaciones/44",
        headers,
      });
      expect(resDel.statusCode).toBe(204);

      estado.borrarExiste = false;
      const resDel404 = await app.inject({
        method: "DELETE",
        url: "/api/registros/13/1/relaciones/44",
        headers,
      });
      expect(resDel404.statusCode).toBe(404);

      // Impersonation ver -> 403, actuar -> 428, actuar + confirm -> 201
      const conModo = async (modo: "ver" | "actuar", extra: Record<string, string> = {}) => ({
        [CABECERA_PASE]: await firmarPase(
          claves,
          { EsUsuarioTecnico: true },
          { suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo } },
        ),
        ...MISMO_ORIGEN,
        ...extra,
      });
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/registros/13/1/relaciones",
            headers: await conModo("ver"),
            payload: { idTipoDestino: 5, idRegistroDestino: 2 },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/registros/13/1/relaciones",
            headers: await conModo("actuar"),
            payload: { idTipoDestino: 5, idRegistroDestino: 2 },
          })
        ).statusCode,
      ).toBe(428);
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/registros/13/1/relaciones",
            headers: await conModo("actuar", { [CABECERA_CONFIRMAR_ACTUAR]: "1" }),
            payload: { idTipoDestino: 5, idRegistroDestino: 2 },
          })
        ).statusCode,
      ).toBe(201);
      expect(auditoria).toHaveLength(3);

      // D106 audit hygiene: zero subjects or personal names in logs
      const logsTexto = lineas.join("\n");
      expect(logsTexto).toContain("seguridad.relacion.create");
      expect(logsTexto).toContain("seguridad.relacion.delete");
      expect(logsTexto).not.toContain("Asunto secreto buzón");
      expect(logsTexto).not.toContain("Persona Prueba01");
      expect(logsTexto).not.toContain("Persona Prueba09");
    } finally {
      await app.close();
    }
  });
});

describe("Phase-3 attachments upload and delete routes", () => {
  let dirTemp: string;
  let claves: Claves;
  let app: FastifyInstance | undefined;

  beforeEach(async () => {
    dirTemp = await mkdtemp(join(tmpdir(), "seguridad-fase3-adj-"));
    claves = await crearClaves();
  });

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
    await rm(dirTemp, { recursive: true, force: true });
  });

  it("enforces 503 without DB/almacen, 403 CSRF, 415 Content-Type, and 400 filename validation", async () => {
    const { logger } = crearLoggerConCaptura();
    const pase = await firmarPase(claves);

    // Without DB
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), { logger });
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/13/1/adjuntos",
          headers: {
            [CABECERA_PASE]: pase,
            ...MISMO_ORIGEN,
            "content-type": "application/octet-stream",
            [CABECERA_NOMBRE_ADJUNTO]: "doc.pdf",
          },
          payload: Buffer.from("contenido"),
        })
      ).statusCode,
    ).toBe(503);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: "/api/registros/13/1/adjuntos/5",
          headers: { [CABECERA_PASE]: pase, ...MISMO_ORIGEN },
        })
      ).statusCode,
    ).toBe(503);
    await app.close();

    // With DB but without almacen
    const { db } = crearKyselySimulado(() => ({ rows: [] }));
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/13/1/adjuntos",
          headers: {
            [CABECERA_PASE]: pase,
            ...MISMO_ORIGEN,
            "content-type": "application/octet-stream",
            [CABECERA_NOMBRE_ADJUNTO]: "doc.pdf",
          },
          payload: Buffer.from("contenido"),
        })
      ).statusCode,
    ).toBe(503);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: "/api/registros/13/1/adjuntos/5",
          headers: { [CABECERA_PASE]: pase, ...MISMO_ORIGEN },
        })
      ).statusCode,
    ).toBe(503);
    await app.close();

    // With DB + real almacen: CSRF, Content-Type, bad filename headers, oversized content-length
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: adaptadorAnexosFs(dirTemp),
    });

    // Cross-origin CSRF -> 403
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/13/1/adjuntos",
          headers: {
            [CABECERA_PASE]: pase,
            ...ORIGEN_CRUZADO,
            "content-type": "application/octet-stream",
            [CABECERA_NOMBRE_ADJUNTO]: "doc.pdf",
          },
          payload: Buffer.from("contenido"),
        })
      ).statusCode,
    ).toBe(403);

    // Wrong Content-Type -> 415
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/13/1/adjuntos",
          headers: {
            [CABECERA_PASE]: pase,
            ...MISMO_ORIGEN,
            "content-type": "text/plain",
            [CABECERA_NOMBRE_ADJUNTO]: "doc.pdf",
          },
          payload: Buffer.from("contenido"),
        })
      ).statusCode,
    ).toBe(415);

    // Missing / invalid / traversal / malformed-URI filename -> 400
    for (const nombreCabecera of [
      undefined,
      "",
      "%E0%A4%A",
      "..",
      encodeURIComponent("../x.pdf"),
    ]) {
      const headers: Record<string, string> = {
        [CABECERA_PASE]: pase,
        ...MISMO_ORIGEN,
        "content-type": "application/octet-stream",
      };
      if (nombreCabecera !== undefined) headers[CABECERA_NOMBRE_ADJUNTO] = nombreCabecera;
      const res = await app.inject({
        method: "POST",
        url: "/api/registros/13/1/adjuntos",
        headers,
        payload: Buffer.from("contenido"),
      });
      expect(res.statusCode).toBe(400);
    }

    // Oversized declared Content-Length -> 413
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/13/1/adjuntos",
          headers: {
            [CABECERA_PASE]: pase,
            ...MISMO_ORIGEN,
            "content-type": "application/octet-stream",
            "content-length": String(MAX_BYTES_ADJUNTO + 1),
            [CABECERA_NOMBRE_ADJUNTO]: "grande.pdf",
          },
          payload: Buffer.from("x"),
        })
      ).statusCode,
    ).toBe(413);
  });

  it("uploads with real adaptadorAnexosFs, rejects empty/duplicate, and deletes physical file cleanly with D106 audit", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    let duplicado = false;
    let existeEnBd = true;

    const { db, consultas, getRollbacks } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("tbcorrespondencia")) {
        return { rows: [{ id: 1 }] };
      }
      if (sqlText.includes("lower(btrim(nombreadjuntolocal))")) {
        return { rows: duplicado ? [{ id: 7 }] : [] };
      }
      if (sqlText.includes("INSERT INTO seguridad_legacy.tb0adjuntos")) {
        return { rows: [{ id: 7, fecha: "2026-04-20" }] };
      }
      if (sqlText.includes("SELECT nullif(btrim(nombreadjunto)")) {
        return { rows: existeEnBd ? [{ nombre_almacen: "13_00007.PDF" }] : [] };
      }
      if (sqlText.includes("DELETE FROM seguridad_legacy.tb0adjuntos")) {
        return { rows: existeEnBd ? [{ nombre_almacen: "13_00007.PDF" }] : [] };
      }
      return { rows: [] };
    });

    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: adaptadorAnexosFs(dirTemp),
    });

    const pase = await firmarPase(claves);
    const nombreOriginal = "Informe evaluación confidencial 01.PDF";
    const contenido = Buffer.from("%PDF-1.4 contenido binario de prueba\n", "utf8");

    // Empty file -> 400 without opening a transaction
    const resVacio = await app.inject({
      method: "POST",
      url: "/api/registros/13/1/adjuntos",
      headers: {
        [CABECERA_PASE]: pase,
        ...MISMO_ORIGEN,
        "content-type": "application/octet-stream",
        [CABECERA_NOMBRE_ADJUNTO]: encodeURIComponent(nombreOriginal),
      },
      payload: Buffer.alloc(0),
    });
    expect(resVacio.statusCode).toBe(400);
    expect(resVacio.json()).toEqual({ error: "El archivo está vacío." });
    expect(getRollbacks()).toBe(0);

    // Duplicate filename -> 409
    duplicado = true;
    const resDup = await app.inject({
      method: "POST",
      url: "/api/registros/13/1/adjuntos",
      headers: {
        [CABECERA_PASE]: pase,
        ...MISMO_ORIGEN,
        "content-type": "application/octet-stream",
        [CABECERA_NOMBRE_ADJUNTO]: encodeURIComponent(nombreOriginal),
      },
      payload: contenido,
    });
    expect(resDup.statusCode).toBe(409);
    expect(resDup.json()).toEqual({
      error: "Ya existe un archivo adjunto con el mismo nombre en este registro.",
      codigo: CODIGO_ADJUNTO_DUPLICADO,
    });

    // Happy path upload -> 201, file written as 13_00007.PDF, adjuntoencriptado = NULL
    duplicado = false;
    const resUp = await app.inject({
      method: "POST",
      url: "/api/registros/13/1/adjuntos",
      headers: {
        [CABECERA_PASE]: pase,
        ...MISMO_ORIGEN,
        "content-type": "application/octet-stream",
        [CABECERA_NOMBRE_ADJUNTO]: encodeURIComponent(nombreOriginal),
      },
      payload: contenido,
    });
    expect(resUp.statusCode).toBe(201);
    expect(adjuntoFichaSchema.parse(resUp.json())).toEqual({
      id: 7,
      nombreLocal: nombreOriginal,
      nombreAlmacen: "13_00007.PDF",
      fecha: "2026-04-20",
      encriptado: false,
    });

    const disco = await readFile(join(dirTemp, "13_00007.PDF"));
    expect(disco).toEqual(contenido);

    const insertSql = consultas.find((c) =>
      c.sql.includes("INSERT INTO seguridad_legacy.tb0adjuntos"),
    );
    expect(insertSql?.sql).toContain("NULL");

    // Delete removes physical file -> 204
    const resDel = await app.inject({
      method: "DELETE",
      url: "/api/registros/13/1/adjuntos/7",
      headers: { [CABECERA_PASE]: pase, ...MISMO_ORIGEN },
    });
    expect(resDel.statusCode).toBe(204);
    await expect(access(join(dirTemp, "13_00007.pdf"))).rejects.toThrow();

    // Delete succeeds (204) even when physical file is already absent on disk
    const resDelSinFichero = await app.inject({
      method: "DELETE",
      url: "/api/registros/13/1/adjuntos/7",
      headers: { [CABECERA_PASE]: pase, ...MISMO_ORIGEN },
    });
    expect(resDelSinFichero.statusCode).toBe(204);

    // Delete missing DB row -> 404
    existeEnBd = false;
    const resDel404 = await app.inject({
      method: "DELETE",
      url: "/api/registros/13/1/adjuntos/999",
      headers: { [CABECERA_PASE]: pase, ...MISMO_ORIGEN },
    });
    expect(resDel404.statusCode).toBe(404);

    // D106 audit hygiene: opaque IDs only, zero filenames or temp dir paths
    const logsTexto = lineas.join("\n");
    expect(logsTexto).toContain("seguridad.adjunto.create");
    expect(logsTexto).toContain("seguridad.adjunto.delete");
    expect(logsTexto).not.toContain(nombreOriginal);
    expect(logsTexto).not.toContain("13_00007.pdf");
    expect(logsTexto).not.toContain(dirTemp);
  });

  it("maps storage errors (413, 502, 503 raiz-inexistente) and compensates orphan file if DB commit fails", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const pase = await firmarPase(claves);

    // 1. raiz-inexistente on POST and DELETE (and DELETE must NOT delete DB row!)
    const { db: dbRaiz, consultas: consultasRaiz } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("tbcorrespondencia")) return { rows: [{ id: 1 }] };
      if (sqlText.includes("INSERT INTO seguridad_legacy.tb0adjuntos")) {
        return { rows: [{ id: 8, fecha: "2026-04-20" }] };
      }
      if (sqlText.includes("SELECT nullif(btrim(nombreadjunto)")) {
        return { rows: [{ nombre_almacen: "13_00008.pdf" }] };
      }
      return { rows: [] };
    });

    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db: dbRaiz,
      almacen: adaptadorAnexosFs(join(dirTemp, "no-montado")),
    });
    const resPost503 = await app.inject({
      method: "POST",
      url: "/api/registros/13/1/adjuntos",
      headers: {
        [CABECERA_PASE]: pase,
        ...MISMO_ORIGEN,
        "content-type": "application/octet-stream",
        [CABECERA_NOMBRE_ADJUNTO]: "doc.pdf",
      },
      payload: Buffer.from("abc"),
    });
    expect(resPost503.statusCode).toBe(503);
    expect(resPost503.body).not.toContain("no-montado");

    const resDel503 = await app.inject({
      method: "DELETE",
      url: "/api/registros/13/1/adjuntos/8",
      headers: { [CABECERA_PASE]: pase, ...MISMO_ORIGEN },
    });
    expect(resDel503.statusCode).toBe(503);
    expect(
      consultasRaiz.some((c) => c.sql.includes("DELETE FROM seguridad_legacy.tb0adjuntos")),
    ).toBe(false);
    await app.close();

    // 2. demasiado-grande (413) & error-escritura (502) with atomic rollback/discard
    for (const [causa, estadoEsperado, deshechas] of [
      ["demasiado-grande", 413, 0],
      ["error-escritura", 502, 1],
    ] as const) {
      let descartado = false;
      const { db: dbErr, getRollbacks } = crearKyselySimulado((sqlText) => {
        if (sqlText.includes("tbcorrespondencia")) return { rows: [{ id: 1 }] };
        if (sqlText.includes("INSERT INTO seguridad_legacy.tb0adjuntos")) {
          return { rows: [{ id: 9, fecha: "2026-04-20" }] };
        }
        return { rows: [] };
      });
      const almacenFallo: PuertoAlmacenAnexos = {
        guardar: async () => {
          throw new Error("not used");
        },
        recibir: async () => {
          if (causa === "demasiado-grande") {
            throw new ErrorAlmacenAnexos("demasiado-grande", "too large");
          }
          return {
            bytes: 10,
            confirmar: async () => {
              throw new ErrorAlmacenAnexos("error-escritura", "disk full");
            },
            descartar: async () => {
              descartado = true;
            },
          };
        },
        leer: async () => {
          throw new Error("not used");
        },
        borrar: async () => {},
        existe: async () => true,
      };
      app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
        logger,
        db: dbErr,
        almacen: almacenFallo,
      });
      const res = await app.inject({
        method: "POST",
        url: "/api/registros/13/1/adjuntos",
        headers: {
          [CABECERA_PASE]: pase,
          ...MISMO_ORIGEN,
          "content-type": "application/octet-stream",
          [CABECERA_NOMBRE_ADJUNTO]: "secreto-fallo.pdf",
        },
        payload: Buffer.from("0123456789"),
      });
      expect(res.statusCode).toBe(estadoEsperado);
      expect(getRollbacks()).toBe(deshechas);
      if (causa === "error-escritura") expect(descartado).toBe(true);
      await app.close();
    }

    // 3. DB commit failure AFTER confirmar() compensates by deleting the physical file
    const { db: dbCommitFail } = crearKyselySimulado(
      (sqlText) => {
        if (sqlText.includes("tbcorrespondencia")) return { rows: [{ id: 1 }] };
        if (sqlText.includes("INSERT INTO seguridad_legacy.tb0adjuntos")) {
          return { rows: [{ id: 15, fecha: "2026-04-20" }] };
        }
        return { rows: [] };
      },
      { fallarCommit: true },
    );
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db: dbCommitFail,
      almacen: adaptadorAnexosFs(dirTemp),
    });
    const resCommitFail = await app.inject({
      method: "POST",
      url: "/api/registros/13/1/adjuntos",
      headers: {
        [CABECERA_PASE]: pase,
        ...MISMO_ORIGEN,
        "content-type": "application/octet-stream",
        [CABECERA_NOMBRE_ADJUNTO]: "no-huerfano.pdf",
      },
      payload: Buffer.from("contenido que no debe quedar huérfano"),
    });
    expect(resCommitFail.statusCode).toBe(500);
    await expect(access(join(dirTemp, "13_00015.pdf"))).rejects.toThrow();

    // Ensure secret filename never appeared in error logs
    expect(lineas.join("\n")).not.toContain("secreto-fallo.pdf");
  });

  it.each([
    ["the row is there: only the answer was lost", true, 201],
    ["nobody can tell", false, 500],
  ])("keeps the file when the commit fails and %s", async (_caso, responde, esperado) => {
    const { logger, lineas } = crearLoggerConCaptura();
    const { db } = crearKyselySimulado(
      (sqlText) => {
        if (sqlText.includes("tbcorrespondencia")) return { rows: [{ id: 1 }] };
        if (sqlText.includes("INSERT INTO seguridad_legacy.tb0adjuntos"))
          return { rows: [{ id: 16, fecha: "2026-04-20" }] };
        if (!sqlText.includes("WHERE idadjunto =")) return { rows: [] };
        if (responde) return { rows: [{ id: 16 }] };
        throw new Error("Simulated lost connection");
      },
      { fallarCommit: true },
    );
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: adaptadorAnexosFs(dirTemp),
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/registros/13/1/adjuntos",
      headers: {
        [CABECERA_PASE]: await firmarPase(claves),
        ...MISMO_ORIGEN,
        "content-type": "application/octet-stream",
        [CABECERA_NOMBRE_ADJUNTO]: "reservado.pdf",
      },
      payload: Buffer.from("contenido"),
    });
    expect(res.statusCode).toBe(esperado);
    expect(await readFile(join(dirTemp, "13_00016.pdf"), "utf8")).toBe("contenido");
    const texto = lineas.join("\n");
    expect(texto.includes("seguridad.adjunto.create")).toBe(esperado === 201);
    expect(texto.includes("seguridad.adjunto.fichero_huerfano")).toBe(esperado === 500);
    expect(texto.includes("seguridad.adjunto.confirmacion_perdida")).toBe(esperado === 201);
    expect(texto).not.toMatch(/reservado|13_00016/);
  });

  it("removes at start-up what a crash left half received, not an upload in progress", async () => {
    const [vieja, reciente] = [`.${randomUUID()}.tmp`, `.${randomUUID()}.tmp`];
    for (const nombre of [vieja, reciente, "13_00001.pdf"])
      await writeFile(join(dirTemp, nombre), "x");
    const anteayer = new Date(Date.now() - 48 * 60 * 60 * 1000);
    for (const nombre of [vieja, "13_00001.pdf"])
      await utimes(join(dirTemp, nombre), anteayer, anteayer);
    const libre = createServer().listen(0, "127.0.0.1");
    await once(libre, "listening");
    const { port } = libre.address() as AddressInfo;
    await new Promise((sigue) => libre.close(sigue));
    const servidor = spawn(
      process.execPath,
      ["--conditions=development", "--import", "tsx", join("src", "server", "index.ts")],
      {
        cwd: join(import.meta.dirname, ".."),
        env: {
          ...process.env,
          NODE_ENV: "production",
          PORT: String(port),
          DATABASE_URL: "",
          LANZADERA_JWKS: JSON.stringify(claves.jwks),
          ANEXOS_FS_RAIZ: dirTemp,
        },
      },
    );
    let salida = "";
    for (const flujo of [servidor.stdout, servidor.stderr])
      flujo.on("data", (trozo) => {
        salida += trozo;
      });
    try {
      await vi.waitFor(() => expect(salida).toContain("almacen.temporales"), 30_000);
    } finally {
      servidor.kill();
    }
    expect((await readdir(dirTemp)).sort()).toEqual([reciente, "13_00001.pdf"].sort());
    expect(salida).toMatch(/"borrados":1,"fallidos":0/);
    expect(salida).not.toMatch(/\.tmp|13_00001/);
  }, 40_000);

  it("enforces impersonation on attachment upload and delete", async () => {
    const { logger } = crearLoggerConCaptura();
    await writeFile(join(dirTemp, "13_00020.pdf"), Buffer.from("ok"));
    const { db, auditoria } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("tbcorrespondencia")) return { rows: [{ id: 1 }] };
      if (sqlText.includes("INSERT INTO seguridad_legacy.tb0adjuntos")) {
        return { rows: [{ id: 21, fecha: "2026-04-20" }] };
      }
      if (sqlText.includes("SELECT nullif(btrim(nombreadjunto)")) {
        return { rows: [{ nombre_almacen: "13_00020.pdf" }] };
      }
      if (sqlText.includes("DELETE FROM seguridad_legacy.tb0adjuntos")) {
        return { rows: [{ nombre_almacen: "13_00020.pdf" }] };
      }
      return { rows: [] };
    });

    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
      almacen: adaptadorAnexosFs(dirTemp),
    });

    const conModo = async (modo: "ver" | "actuar", extra: Record<string, string> = {}) => ({
      [CABECERA_PASE]: await firmarPase(
        claves,
        { EsUsuarioTecnico: true },
        { suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo } },
      ),
      ...MISMO_ORIGEN,
      ...extra,
    });

    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/13/1/adjuntos",
          headers: await conModo("ver", {
            "content-type": "application/octet-stream",
            [CABECERA_NOMBRE_ADJUNTO]: "prueba.pdf",
          }),
          payload: Buffer.from("datos"),
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: "DELETE",
          url: "/api/registros/13/1/adjuntos/20",
          headers: await conModo("actuar"),
        })
      ).statusCode,
    ).toBe(428);

    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/13/1/adjuntos",
          headers: await conModo("actuar", {
            [CABECERA_CONFIRMAR_ACTUAR]: "1",
            "content-type": "application/octet-stream",
            [CABECERA_NOMBRE_ADJUNTO]: "prueba.pdf",
          }),
          payload: Buffer.from("datos"),
        })
      ).statusCode,
    ).toBe(201);

    expect(
      (
        await app.inject({
          method: "DELETE",
          url: "/api/registros/13/1/adjuntos/20",
          headers: await conModo("actuar", { [CABECERA_CONFIRMAR_ACTUAR]: "1" }),
        })
      ).statusCode,
    ).toBe(204);

    expect(auditoria).toHaveLength(4);
  });
});
