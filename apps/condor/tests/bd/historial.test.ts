import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import type { HistorialSolicitud } from "../../src/shared/historial.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const config = () => loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) });
const DIA = 24 * 60;

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
beforeEach(async () => {
  bd = await crearBd();
  expect((await migrarReplica(bd.db)).error).toBeUndefined();
  expect(ejecutar(bd, "seed.ts").status).toBe(0);
  claves = await crearClaves();
  app = await buildApp(config(), { logger, db: createDb<Database>(bd.url, logger) });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await app.close();
  await bd.cerrar();
});

const pedir = async (id: number | string, permisos = { EsUsuarioTecnico: true }, servidor = app) =>
  servidor.inject({
    url: `/api/solicitudes/${id}/historial`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, permisos, { sub: "900003" }) },
  });

async function historial(id: number): Promise<HistorialSolicitud> {
  const res = await pedir(id);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const ejecutarSql = (orden: string) => sql.raw(orden).execute(bd.db);

it("[CON-009/tiempo-por-estado] de una aprobada suma las visitas repetidas y da todos los estados", async () => {
  const { tiempoCiclo, estados } = await historial(1005);
  expect(tiempoCiclo).toEqual({ minutos: 86 * DIA, enCurso: false });
  const dias = [1, 2, 20, 10, 3, 35, 15, 0, 0];
  expect(estados.map((e) => e.minutos)).toEqual(dias.map((n) => n * DIA));
  expect(estados.at(-1)?.nombre).toBe("Rechazado");
  expect(estados.slice(3, 5).map((e) => e.detalle?.vueltas)).toEqual([null, 2]);
});

it("[CON-009/tiempo-de-ciclo] de una abierta cuenta hasta ahora en Madrid, con el servidor en otra zona", async () => {
  vi.stubEnv("TZ", "America/New_York");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T08:30:00Z") });
  const abierta = await historial(1001);
  expect(abierta.tiempoCiclo).toEqual({ minutos: 41 * DIA + 30, enCurso: true });
});

it("[CON-009/historial-de-estados] ordena los cambios por fecha y, en el mismo segundo, por número", async () => {
  await ejecutarSql("DELETE FROM condor_legacy.tblogestados WHERE idsolicitud = 1003");
  await ejecutarSql(`INSERT INTO condor_legacy.tblogestados
    (idsolicitud, idestadoanterior, idestadonuevo, fechatransicion, usuariotransicion) VALUES
    (1003, 2, 3, '2026-12-22 09:00', 'Persona Prueba08'),
    (1003, 1, 2, '2026-12-21 09:00', 'Persona Prueba09'),
    (1003, 3, 2, '2026-12-22 09:00', 'Persona Prueba08'),
    (1003, 2, 3, '2026-12-22 09:00', 'Persona Prueba07'), (1003, 2, 3, NULL, 'Sin fecha')`);
  const { estados } = await historial(1003);
  expect(estados.slice(0, 2).map((e) => e.minutos)).toEqual([DIA, DIA]);
  const fecha = "2026-12-22T09:00:00";
  expect(estados[1]?.detalle).toMatchObject({ inicio: fecha, cerradoPor: "Persona Prueba07" });
});

it("[CON-009/historial-de-estados] las vueltas cuentan los rechazos activos o no, y la última con el RAC", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idestadointerno = 7");
  await ejecutarSql(`INSERT INTO condor_legacy.tbrechazos (idsolicitud, esactivo)
    VALUES (1004, 0), (1002, 0)`);
  // The Access does not read this table.
  await ejecutarSql("INSERT INTO condor_legacy.tbhistorialrechazos (idsolicitud) VALUES (1004)");
  await ejecutarSql(`INSERT INTO condor_legacy.tbvalidacionrevision (idsolicitud, ordinal)
    VALUES (1004, 4), (1004, 3), (1004, NULL)`);
  const { estados } = await historial(1004);
  expect(estados.slice(0, 6).map((e) => e.detalle?.vueltas)).toEqual([null, null, 2, 2, 4, 4]);
});

it("responde a los errores igual que el resumen", async () => {
  await ejecutarSql("UPDATE condor_legacy.tbsolicitudes SET idexpediente = 999");
  for (const id of [9999, 1002]) {
    const res = await pedir(id);
    expect([res.statusCode, res.json().error]).toEqual([404, "No se ha encontrado la solicitud."]);
  }
  const noValida = await pedir("abc");
  const error = "El número de solicitud no es válido.";
  expect([noValida.statusCode, noValida.json()]).toEqual([400, { error }]);
  expect((await app.inject({ url: "/api/solicitudes/1001/historial" })).statusCode).toBe(401);
  expect((await pedir(1001, { EsUsuarioTecnico: false })).statusCode).toBe(403);
  const sinBd = await buildApp(config(), { logger });
  expect((await pedir(1001, undefined, sinBd)).statusCode).toBe(503);
  await sinBd.close();
});
