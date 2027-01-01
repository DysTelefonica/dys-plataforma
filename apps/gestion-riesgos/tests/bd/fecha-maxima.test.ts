import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { fechaIso } from "../../src/server/publicabilidad.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { REPARTO_PROPIO } from "../../src/server/seed-personas.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { conectarConRolRestringido } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let restringida: Awaited<ReturnType<typeof conectarConRolRestringido>>;

/** Only the date is fixed: the database connection needs real timers. */
const hoyEs = (iso: string) =>
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${iso}T12:00:00`) });

beforeEach(async () => {
  hoyEs("2026-12-29");
  bd = await crearBd(true);
  // Project 1: edition 2 published on 2026-10-30 and edition 3 open, last changed on 2026-12-27.
  // Its stored planned end and the end of contract of its expediente are both 2027-06-27.
  await sembrar(bd.db, "2026-12-29", REPARTO_PROPIO);
  claves = await crearClaves();
  restringida = await conectarConRolRestringido(bd);
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: restringida.db,
  });
});

afterEach(async () => {
  vi.useRealTimers();
  await app.close();
  await restringida.retirarRol();
  await bd.cerrar();
});

async function pedir(method: "PATCH" | "POST" | "DELETE", ruta: string, payload?: object) {
  const pase = await firmarPase(
    claves,
    { EsUsuarioCalidad: true },
    { sub: String(REPARTO_PROPIO.calidad1.id), nombre: REPARTO_PROPIO.calidad1.nombre },
  );
  const res = await app.inject({
    method,
    url: `/api/gestiones/1${ruta}`,
    headers: { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin" },
    payload,
  });
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json().fechaMaxProximaPublicacion;
}

const guardarProyecto = () =>
  pedir("PATCH", "", {
    proyecto: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto Prueba Uno",
    juridica: "Jurídica Prueba A",
    codigoDocumento: "GR-EXP-PRUEBA-01",
    nombreUsuarioCalidad: REPARTO_PROPIO.calidad1.nombre,
    elaborado: REPARTO_PROPIO.tecnico1.nombre,
    revisado: REPARTO_PROPIO.calidad1.nombre,
    aprobado: REPARTO_PROPIO.calidad2.nombre,
    paraInformeAvisos: "Sí",
    enUte: "No",
  });

const crearRiesgo = () =>
  pedir("POST", "/riesgos", {
    descripcion: "Descripción de prueba",
    causaRaiz: "Causa de prueba",
    fechaDetectado: "2026-12-20",
    entidadDetecta: "Persona",
    detectadoPor: REPARTO_PROPIO.tecnico1.nombre,
    origen: "Ejecución",
    codRiesgoBiblioteca: "BIB-002",
    plazo: "Medio",
    coste: "Medio",
    calidad: "Medio",
    vulnerabilidad: "Medio",
    mitigacion: "Reducir",
  });

const publicar = () =>
  sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET fechapublicacion = '2026-12-28' WHERE idedicion = 2`.execute(
    bd.db,
  );

const reabrir = async () => {
  await publicar();
  return pedir("POST", "/ediciones/2/reabrir");
};

/** Leaves project 1 as its first edition, not yet published. */
async function dejarSoloPrimeraEdicion(registro: string) {
  await sql`DELETE FROM gestion_riesgos_legacy.tbproyectosediciones WHERE idedicion = 2`.execute(
    bd.db,
  );
  await sql`
    UPDATE gestion_riesgos_legacy.tbproyectosediciones SET edicion = 1, fechapublicacion = NULL
    WHERE idedicion = 1
  `.execute(bd.db);
  await sql`
    UPDATE gestion_riesgos_legacy.tbproyectos SET fecharegistroinicial = ${`${registro} 10:30:00`}
    WHERE idproyecto = 1
  `.execute(bd.db);
}

const finDeContrato = (fecha: string | null) =>
  sql`UPDATE expedientes_legacy.tbexpedientes SET fechafincontrato = ${fecha} WHERE idexpediente = 1`.execute(
    bd.db,
  );

async function guardadas(idEdicion: number) {
  const { rows } = await sql<{ proyecto: Date | null; edicion: Date | null }>`
    SELECT p.fechamaxproximapublicacion AS proyecto, e.fechamaxproximapublicacion AS edicion
    FROM gestion_riesgos_legacy.tbproyectos p
    JOIN gestion_riesgos_legacy.tbproyectosediciones e ON e.idproyecto = p.idproyecto
    WHERE e.idedicion = ${idEdicion}
  `.execute(bd.db);
  return [fechaIso(rows[0]?.proyecto), fechaIso(rows[0]?.edicion)];
}

describe("GR-153: fecha máxima de próxima publicación (BD)", () => {
  it.each([
    ["aún no ha llegado", "2026-12-26", "2027-01-02"],
    ["es hoy", "2026-12-22", "2026-12-29"],
    ["ya ha pasado", "2026-12-21", "2027-01-05"],
  ])(
    "sin edición publicada, si registro + 7 días %s, guardar dos veces da la misma fecha",
    async (_caso, registro, esperada) => {
      await dejarSoloPrimeraEdicion(registro);
      for (const _vez of [1, 2]) {
        expect(await guardarProyecto()).toBe(esperada);
        expect(await guardadas(1)).toEqual([esperada, esperada]);
      }
    },
  );

  it("sin edición publicada, guardar otro día no retrasa la fecha", async () => {
    await dejarSoloPrimeraEdicion("2026-12-26");
    for (const hoy of ["2026-12-29", "2026-12-30"]) {
      hoyEs(hoy);
      expect(await guardarProyecto()).toBe("2027-01-02");
    }
  });

  it("guardar el proyecto recalcula la fecha con la edición 2 o posterior", async () => {
    expect(await guardadas(2)).toEqual(["2027-01-28", "2027-01-28"]);
    expect(await guardarProyecto()).toBe("2027-01-03");
    expect(await guardadas(2)).toEqual(["2027-01-03", "2027-01-03"]);
  });

  it("guardar un proyecto cerrado lo deja sin fecha", async () => {
    await publicar();
    await sql`UPDATE gestion_riesgos_legacy.tbproyectos SET fechacierre = '2026-12-28' WHERE idproyecto = 1`.execute(
      bd.db,
    );
    expect(await guardarProyecto()).toBeNull();
    expect(await guardadas(2)).toEqual([null, "2027-01-28"]);
  });

  it.each([
    ["guardar el proyecto", guardarProyecto],
    ["crear un riesgo", crearRiesgo],
    ["reabrir la edición", reabrir],
  ])("%s usa el fin de contrato del expediente, no la copia del proyecto", async (_caso, hacer) => {
    await finDeContrato("2026-10-25");
    expect(await hacer()).toBe("2026-11-09");
    expect(await guardadas(2)).toEqual(["2026-11-09", "2026-11-09"]);
  });

  it.each([
    ["el fin de contrato + 15 días", "2026-10-25", "2026-11-09"],
    ["la última publicación + 3 meses", null, "2026-11-15"],
  ])("eliminar la edición deja %s si es lo primero", async (_caso, fin, esperada) => {
    // With an earlier published edition, the one that becomes open again has a previous publication.
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbproyectosediciones (idproyecto, edicion, fechapublicacion)
      VALUES (1, 1, '2026-08-15')
    `.execute(bd.db);
    await sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET fechaultimocambio = NULL WHERE idedicion = 1`.execute(
      bd.db,
    );
    await finDeContrato(fin);
    expect(await pedir("DELETE", "/ediciones/2")).toBe(esperada);
    expect(await guardadas(1)).toEqual([esperada, esperada]);
  });

  it("sin fin de contrato en el expediente, la copia del proyecto no cuenta", async () => {
    await finDeContrato(null);
    await sql`UPDATE gestion_riesgos_legacy.tbproyectos SET fechaprevistacierre = '2026-10-25' WHERE idproyecto = 1`.execute(
      bd.db,
    );
    expect(await guardarProyecto()).toBe("2027-01-03");
  });
});
