import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { MENSAJE_FALLO_ENTREGA } from "../src/server/e2e.js";
import { crearAdaptadorColaE2E } from "../src/server/e2e-exportacion/index.js";
import { generarJsonE2E } from "../src/server/e2e-json/index.js";
import { ErrorEntregaE2E } from "../src/server/entrega-e2e/puerto.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { createLogger, type StructuredLogEvent } from "../src/server/logging/index.js";
import { sembrar } from "../src/server/seed-datos.js";
import { MENSAJES_E2E } from "../src/shared/e2e.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { limpiarEstado, SESSION_SECRET, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Exportación al enlazar (E2EQueue_EnqueueFamilySnapshot + contrato de SANEAMIENTO con Automatización,
 * odd/tasks/e2e-exportador.md L13-L16): con la carpeta de entrada de E2E configurada, Enlazar inserta
 * la fila de TbE2ECola ya «Enviado», entrega el JSON a la carpeta y anota HashUltimaExportacion, todo
 * dentro de la transacción del enlace.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let carpeta: string;
let stderr: string[] = [];

const RAIZ = 9401;
const HIJO = 9402;
const OTRO = 9403; // individual, otra familia
const FAMILIA = [RAIZ, HIJO];
const IDS = [RAIZ, HIJO, OTRO];
const INSTANTE = new Date("2026-12-14T10:00:00Z"); // 11:00 en Madrid
const SECUENCIA = "expedientes_legacy.tbe2ecola_ordinale2e_seq";

async function crear(id: number, flags: [string, string, string, string], padre: number | null) {
  const [esam, eslote, esbasado, esexpediente] = flags;
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente)
    VALUES (${id}, ${padre}, ${`Título ${id}`}, ${`EXP/${id}`}, ${`EXP${id}`},
            ${esam}, ${eslote}, ${esbasado}, ${esexpediente})`.execute(bd.db);
}

const erroresEntrega = (): StructuredLogEvent[] =>
  stderr
    .map((linea) => JSON.parse(linea) as StructuredLogEvent)
    .filter((e) => e.event.code === "e2e.entrega.fallida");

async function montar(
  opciones: { carpeta?: string; entrega?: { entregar: () => Promise<void> } } = {},
): Promise<FastifyInstance> {
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  return buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => INSTANTE,
    ...(opciones.carpeta !== undefined && { carpetaEntradaE2E: opciones.carpeta }),
    ...(opciones.entrega && {
      colaExportacionE2E: crearAdaptadorColaE2E({
        entrega: opciones.entrega,
        ahora: () => INSTANTE,
      }),
    }),
    logger: createLogger({
      serviceName: "expedientes-web",
      environment: "test",
      stdout: { write: () => {} },
      stderr: { write: (linea) => stderr.push(linea) },
    }),
  });
}

async function fijarSecuencia(valor: number) {
  await sql`SELECT setval(${SECUENCIA}, ${valor}, true)`.execute(bd.db);
}

async function cola() {
  return (
    await sql<{
      idexpediente: number;
      ordinale2e: number;
      hashdetectado: string;
      fechadeteccion: string;
      tipoorigen: string;
      estado: string;
      fechaprocesado: string;
      idusuarioorigen: number;
      jsongenerado: string;
      estadoimportacion: string;
    }>`SELECT idexpediente, ordinale2e, hashdetectado,
              to_char(fechadeteccion, 'YYYY-MM-DD HH24:MI:SS') AS fechadeteccion, tipoorigen, estado,
              to_char(fechaprocesado, 'YYYY-MM-DD HH24:MI:SS') AS fechaprocesado, idusuarioorigen,
              jsongenerado, estadoimportacion
       FROM expedientes_legacy.tbe2ecola ORDER BY idcola`.execute(bd.db)
  ).rows;
}

/** Todo lo que el enlace puede tocar (sin la secuencia, que no se deshace). */
async function instantanea() {
  const e = await sql`SELECT * FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const l = await sql`SELECT * FROM expedientes_legacy.tbe2eenlaces ORDER BY idenlace`.execute(
    bd.db,
  );
  const q = await sql`SELECT * FROM expedientes_legacy.tbe2ecola ORDER BY idcola`.execute(bd.db);
  return JSON.stringify([e.rows, l.rows, q.rows]);
}

const alternar = (id: number) =>
  app.inject({ method: "POST", url: `/api/expedientes/${id}/e2e`, headers: cookie });

async function usuarioRedDeTramitadora(): Promise<string> {
  const u = await bd.db
    .selectFrom("expedientes.usuarios")
    .select(["usuario_red", "id_lanzadera"])
    .where("email", "=", TRAMITADORA)
    .executeTakeFirstOrThrow();
  if (!u.usuario_red) throw new Error("Tramitadora 01 sin usuario de red");
  return u.usuario_red;
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  // `lanzadera_legacy.tbusuariosaplicaciones` (réplica 0017) está vacía: el JSON saca los responsables a null.
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  for (const t of ["tbe2eenlaces", "tbe2ecola", "tbultimocambio"]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)}`.execute(bd.db);
  }
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${IDS}::int[])`.execute(
    bd.db,
  );
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL`.execute(bd.db);
  await crear(RAIZ, ["Sí", "No", "No", "No"], null);
  await crear(HIJO, ["No", "Sí", "No", "No"], RAIZ);
  await crear(OTRO, ["No", "No", "No", "Sí"], null);
  await fijarSecuencia(100);
  carpeta = mkdtempSync(join(tmpdir(), "e2e-entrada-"));
  stderr = [];
  app = await montar({ carpeta });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
  rmSync(carpeta, { recursive: true, force: true });
});

describe("Enlazar con la exportación real", () => {
  it("encola exactamente una fila con los valores del contrato y entrega el JSON", async () => {
    const res = await alternar(HIJO);
    expect(res.statusCode, res.body).toBe(200);

    const filas = await cola();
    expect(filas).toHaveLength(1);
    const fila = filas[0];
    if (!fila) throw new Error("sin fila");
    const lanzadera = (
      await bd.db
        .selectFrom("expedientes.usuarios")
        .select("id_lanzadera")
        .where("email", "=", TRAMITADORA)
        .executeTakeFirstOrThrow()
    ).id_lanzadera;
    // El ordinal sale de la secuencia (101), no de MAX+1.
    expect(fila).toMatchObject({
      idexpediente: RAIZ,
      ordinale2e: 101,
      tipoorigen: "Auto",
      estado: "Enviado",
      estadoimportacion: "Pendiente",
      fechadeteccion: "2026-12-14 11:00:00",
      fechaprocesado: "2026-12-14 11:00:00",
      idusuarioorigen: lanzadera,
    });

    // JSON y hash: los de generarJsonE2E con el meta del contrato.
    const esperado = await generarJsonE2E(bd.db, FAMILIA, {
      generadoEn: INSTANTE,
      usuario: await usuarioRedDeTramitadora(),
      ordinal: 101,
    });
    expect(fila.jsongenerado).toBe(esperado.json);
    expect(fila.hashdetectado).toBe(esperado.hash);

    // El fichero: nombre exacto y bytes = JSONGenerado, UTF-8 sin BOM, sin temporales.
    expect(readdirSync(carpeta)).toEqual([`${RAIZ}_101_20261214110000.json`]);
    const bytes = readFileSync(join(carpeta, `${RAIZ}_101_20261214110000.json`));
    expect(bytes.equals(Buffer.from(esperado.json, "utf8"))).toBe(true);
    expect(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);

    // HashUltimaExportacion de la raíz = HashDetectado; el resto de la familia, intacto.
    const hashes = await sql<{ id: number; h: string | null }>`
      SELECT idexpediente AS id, hashultimaexportacion AS h FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY idexpediente`.execute(bd.db);
    expect(hashes.rows.map((r) => [r.id, r.h])).toEqual([
      [RAIZ, esperado.hash],
      [HIJO, null],
      [OTRO, null],
    ]);
  });

  it("si la entrega falla (carpeta inexistente): error claro, sin fila, sin fichero y sin enlaces", async () => {
    await app.close();
    const inexistente = join(carpeta, "no-existe");
    app = await montar({ carpeta: inexistente });
    cookie = await sesionDe(app, TRAMITADORA);
    const antes = await instantanea();

    const res = await alternar(RAIZ);
    expect(res.statusCode, res.body).toBe(502);
    expect(res.json().error).toBe(MENSAJE_FALLO_ENTREGA);
    expect(await instantanea()).toBe(antes);
    expect(readdirSync(carpeta)).toEqual([]);
    const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbe2eenlaces`.execute(bd.db);
    expect(rows).toEqual([]);
    expect(await cola()).toEqual([]);
    const hashes = await sql<{ h: string | null; a: string | null }>`
      SELECT hashultimaexportacion AS h, hashactual AS a FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ANY(${IDS}::int[])`.execute(bd.db);
    expect(hashes.rows.every((r) => r.h === null && r.a === null)).toBe(true);
    const lineas = erroresEntrega();
    expect(lineas).toHaveLength(1);
    expect(lineas[0]?.log.level).toBe("ERROR");
    expect(lineas[0]?.details).toMatchObject({ raiz: RAIZ, causa: "carpeta-inexistente" });
    expect(lineas[0]?.message).not.toContain("{");
  });

  it("si ya existe otro fichero con ese nombre: 502, el fichero queda intacto, sin fila, y un ERROR con la causa", async () => {
    const nombre = `${RAIZ}_101_20261214110000.json`;
    writeFileSync(join(carpeta, nombre), "ajeno");
    const antes = await instantanea();

    const res = await alternar(RAIZ);
    expect(res.statusCode, res.body).toBe(502);
    expect(readFileSync(join(carpeta, nombre), "utf8")).toBe("ajeno");
    expect(await instantanea()).toBe(antes);
    const lineas = erroresEntrega();
    expect(lineas).toHaveLength(1);
    expect(lineas[0]?.details).toMatchObject({
      raiz: RAIZ,
      ordinal: 101,
      causa: "fichero-distinto",
    });
    expect(JSON.stringify(lineas[0])).not.toContain("ajeno");
  });

  it.each([
    ["escritura-parcial", new ErrorEntregaE2E("escritura-parcial", "No se pudo escribir")],
    ["error-escritura", new Error("EACCES simulado")],
  ])(
    "un fallo de entrega con causa %s deshace la operación y se registra con su causa",
    async (causa, fallo) => {
      await app.close();
      app = await montar({
        entrega: {
          entregar: async () => {
            throw fallo;
          },
        },
      });
      cookie = await sesionDe(app, TRAMITADORA);
      const antes = await instantanea();

      const res = await alternar(RAIZ);
      expect(res.statusCode, res.body).toBe(502);
      expect(await instantanea()).toBe(antes);
      const lineas = erroresEntrega();
      expect(lineas).toHaveLength(1);
      expect(lineas[0]?.details).toMatchObject({ raiz: RAIZ, causa });
      expect(lineas[0]?.event.outcome).toBe("failure");
      expect(lineas[0]?.error?.type).toBe(fallo.name);
      expect(JSON.stringify(lineas[0])).not.toContain(fallo.message);
    },
  );

  it("una secuencia por detrás de filas escritas por Access (MAX+1): reintenta con el siguiente valor", async () => {
    for (const o of [101, 102]) {
      await sql`INSERT INTO expedientes_legacy.tbe2ecola
        (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
        VALUES (${OTRO}, ${o}, '2026-01-01 00:00:00', 'Auto', 'Pendiente', 'Pendiente')`.execute(
        bd.db,
      );
    }
    const res = await alternar(RAIZ);
    expect(res.statusCode, res.body).toBe(200);
    const filas = await cola();
    expect(filas.map((f) => [f.idexpediente, f.ordinale2e])).toEqual([
      [OTRO, 101],
      [OTRO, 102],
      [RAIZ, 103],
    ]);
    // El meta del JSON lleva el ordinal definitivo, no el del intento fallido.
    expect(filas[2]?.jsongenerado).toContain('"IDExportacion": 103');
    expect(readdirSync(carpeta)).toEqual([`${RAIZ}_103_20261214110000.json`]);
  });

  it("agotados los reintentos (3): 409 pidiendo reintentar y todo deshecho", async () => {
    for (const o of [101, 102, 103, 104]) {
      await sql`INSERT INTO expedientes_legacy.tbe2ecola
        (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
        VALUES (${OTRO}, ${o}, '2026-01-01 00:00:00', 'Auto', 'Pendiente', 'Pendiente')`.execute(
        bd.db,
      );
    }
    const antes = await instantanea();
    const res = await alternar(RAIZ);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error).toBe(MENSAJES_E2E.choqueOrdinal);
    expect(await instantanea()).toBe(antes);
    expect(readdirSync(carpeta)).toEqual([]);
  });

  it("un 23505 ajeno al índice del ordinal no se reintenta: 500 y todo deshecho", async () => {
    await sql`CREATE UNIQUE INDEX t_ajeno ON expedientes_legacy.tbe2ecola (idexpediente)`.execute(
      bd.db,
    );
    await sql`INSERT INTO expedientes_legacy.tbe2ecola
      (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
      VALUES (${RAIZ}, 5, '2026-01-01 00:00:00', 'Auto', 'Pendiente', 'Pendiente')`.execute(bd.db);
    try {
      const antes = await instantanea();
      const res = await alternar(RAIZ);
      expect(res.statusCode, res.body).toBe(500);
      expect(await instantanea()).toBe(antes);
      expect(readdirSync(carpeta)).toEqual([]);
    } finally {
      await sql`DROP INDEX expedientes_legacy.t_ajeno`.execute(bd.db);
    }
  });

  it("desvincular no toca la cola ni la carpeta", async () => {
    await alternar(RAIZ);
    const antes = JSON.stringify(await cola());
    const res = await alternar(HIJO);
    expect(res.json()).toMatchObject({ accion: "desvincular", enlazado: false });
    expect(JSON.stringify(await cola())).toBe(antes);
    expect(readdirSync(carpeta)).toHaveLength(1);
  });
});

describe("sin carpeta configurada", () => {
  it("la aplicación mantiene el adaptador del MVP: enlaza sin escribir cola ni ficheros", async () => {
    await app.close();
    app = await montar();
    cookie = await sesionDe(app, TRAMITADORA);
    const res = await alternar(RAIZ);
    expect(res.statusCode, res.body).toBe(200);
    expect(await cola()).toEqual([]);
    expect(readdirSync(carpeta)).toEqual([]);
  });
});

describe("configuración", () => {
  const base = {
    NODE_ENV: "test",
    DATABASE_URL: "postgres://x",
    SESSION_SECRET: randomBytes(32).toString("hex"),
  };
  it("E2E_CARPETA_ENTRADA es opcional y se recorta; vacía equivale a sin definir", () => {
    expect(loadConfig(base).carpetaEntradaE2E).toBeUndefined();
    expect(loadConfig({ ...base, E2E_CARPETA_ENTRADA: "  " }).carpetaEntradaE2E).toBeUndefined();
    expect(loadConfig({ ...base, E2E_CARPETA_ENTRADA: " /datos/e2e " }).carpetaEntradaE2E).toBe(
      "/datos/e2e",
    );
  });
});
