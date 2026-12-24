import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { createLogger, type StructuredLogEvent } from "../src/server/logging/index.js";
import type { PuertoAvisoCambioE2E } from "../src/server/notificar-e2e.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { limpiarEstado, SESSION_SECRET, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Los avisos `request.log.*` de los fallos no fatales (aviso a E2E, último cambio) y la
 * traza del adaptador del MVP deben salir por el logger estructurado, no perderse con `logger: false`.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let stdout: string[];
let stderr: string[];
let falla: boolean;

const EXP = 9511;
const HITO = { descripcion: "Entrega", fecha: "2026-05-04", finGarantia: "2028-05-04", importe: 1 };

const eventos = (lineas: string[]): StructuredLogEvent[] =>
  lineas.map((linea) => {
    expect(linea.endsWith("\n")).toBe(true);
    expect(linea.slice(0, -1).includes("\n")).toBe(false);
    return JSON.parse(linea) as StructuredLogEvent;
  });
const alta = () =>
  app.inject({
    method: "POST",
    url: `/api/expedientes/${EXP}/hitos`,
    headers: cookie,
    payload: HITO,
  });

async function crearApp(aviso?: PuertoAvisoCambioE2E) {
  return buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-14T10:00:00Z"),
    avisoCambioE2E: aviso,
    logger: createLogger({
      serviceName: "expedientes-web",
      environment: "test",
      stdout: { write: (l) => stdout.push(l) },
      stderr: { write: (l) => stderr.push(l) },
    }),
  });
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ${EXP}`.execute(
    bd.db,
  );
  await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${EXP}`.execute(
    bd.db,
  );
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, titulo, codexp, fechacreacion, idusuariocreacion)
    VALUES (${EXP}, 'Con avisos', 'LOG/1', '2025-01-01 08:00:00', '1')`.execute(bd.db);
  stdout = [];
  stderr = [];
  falla = false;
  app = await crearApp({
    async avisar() {
      if (falla) throw new Error("E2E no responde");
    },
  });
  cookie = await sesionDe(app, TRAMITADORA);
  stdout.length = 0;
  stderr.length = 0;
});
afterEach(async () => {
  await sql`DROP TRIGGER IF EXISTS uc_fallo ON expedientes_legacy.tbultimocambio`.execute(bd.db);
  await app.close();
});

describe("avisos no fatales por el logger estructurado", () => {
  it("un fallo del aviso a E2E: la escritura sigue y queda un ERROR en stderr con error.*", async () => {
    falla = true;
    const res = await alta();
    expect(res.statusCode, res.body).toBeLessThan(300);

    const errores = eventos(stderr).filter(
      (e) => e.message === "No se pudo avisar del cambio a E2E",
    );
    expect(errores).toHaveLength(1);
    const linea = errores[0] as StructuredLogEvent;
    expect(linea.log.level).toBe("ERROR");
    expect(linea.error?.type).toBe("Error");
    expect(stderr.join("")).not.toContain("E2E no responde");
    expect(linea.details).toEqual({ expediente: EXP });
    expect(linea.correlation.id).toBe(res.headers["x-correlation-id"]);
  });

  it("un fallo de TbUltimoCambio: la escritura sigue y queda su ERROR", async () => {
    await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.uc_fallo() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de Persona Prueba07'
        USING DETAIL = 'Fila de Persona Prueba07'; END $$`.execute(bd.db);
    await sql`CREATE TRIGGER uc_fallo BEFORE INSERT ON expedientes_legacy.tbultimocambio
      FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.uc_fallo()`.execute(bd.db);
    try {
      const res = await alta();
      expect(res.statusCode, res.body).toBeLessThan(300);
      const errores = eventos(stderr).filter(
        (e) => e.message === "No se pudo registrar el último cambio",
      );
      expect(errores).toHaveLength(1);
      expect(errores[0]?.log.level).toBe("ERROR");
      // Se sabe qué ha fallado por el texto y el código; lo que escribe PostgreSQL puede llevar datos.
      expect(errores[0]?.error?.code).toBe("P0001");
      expect([...stdout, ...stderr].join("")).not.toContain("Persona Prueba07");
    } finally {
      await sql`DROP TRIGGER IF EXISTS uc_fallo ON expedientes_legacy.tbultimocambio`.execute(
        bd.db,
      );
      await sql`DROP FUNCTION IF EXISTS expedientes_legacy.uc_fallo()`.execute(bd.db);
    }
  });

  it("la traza del adaptador del MVP sale por stdout como INFO", async () => {
    await app.close();
    app = await crearApp();
    cookie = await sesionDe(app, TRAMITADORA);
    stdout.length = 0;
    const res = await alta();
    expect(res.statusCode, res.body).toBeLessThan(300);
    const trazas = eventos(stdout).filter((e) => e.message.startsWith("Aviso a E2E sin enviar"));
    expect(trazas).toHaveLength(1);
    expect(trazas[0]?.log.level).toBe("INFO");
    expect(trazas[0]?.details).toEqual({ expediente: EXP });
  });

  it("request.start y request.end salen una sola vez (sin el registro propio de Fastify)", async () => {
    const res = await alta();
    expect(res.statusCode, res.body).toBeLessThan(300);
    const todos = eventos([...stdout, ...stderr]);
    expect(todos.filter((e) => e.event.action === "request.start")).toHaveLength(1);
    expect(todos.filter((e) => e.event.action === "request.end")).toHaveLength(1);
    expect(todos.filter((e) => e.message === "incoming request")).toHaveLength(0);
    expect(todos.filter((e) => e.message === "request completed")).toHaveLength(0);
  });
});
