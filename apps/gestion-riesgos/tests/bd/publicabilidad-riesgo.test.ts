import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type RawBuilder, sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { REPARTO_PROPIO } from "../../src/server/seed-personas.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { conectarConRolRestringido } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let retirarRol: () => Promise<unknown>;

/** The app runs with the production grants, so a missing SELECT also fails here. */
beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-29", REPARTO_PROPIO);
  claves = await crearClaves();
  const rol = await conectarConRolRestringido(bd);
  retirarRol = rol.retirarRol;
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: rol.db,
  });
});

afterEach(async () => {
  await app.close();
  await retirarRol();
  await bd.cerrar();
});

/** Verdict of every risk of edition 3, checking that tree and sheet agree. */
async function veredictos(): Promise<Record<string, string | null>> {
  const headers = {
    [CABECERA_PASE]: await firmarPase(
      claves,
      { EsUsuarioCalidad: true },
      { sub: String(REPARTO_PROPIO.calidad1.id), nombre: REPARTO_PROPIO.calidad1.nombre },
    ),
  };
  const arbol = await app.inject({ url: "/api/gestiones/1/arbol", headers });
  expect(arbol.statusCode).toBe(200);
  const resultado: Record<string, string | null> = {};
  for (const r of arbol.json().riesgos) {
    const ficha = await app.inject({ url: `/api/gestiones/1/riesgos/${r.idRiesgo}`, headers });
    expect(ficha.statusCode).toBe(200);
    const { incompleto, motivoIncompleto } = ficha.json().riesgo;
    expect([incompleto, motivoIncompleto]).toEqual([r.incompleto, r.motivoIncompleto]);
    expect(incompleto).toBe(motivoIncompleto !== null);
    resultado[r.codigo] = motivoIncompleto;
  }
  return resultado;
}

const ejecutar = (consulta: RawBuilder<unknown>) => consulta.execute(bd.db);

const SIN_CONTINGENCIA = "Es alto o muy alto y no tiene ningún plan de contingencia definido.";

it("decide por los datos del riesgo y no por hayerrorenriesgo, igual en el árbol y en la ficha", async () => {
  await ejecutar(sql`
    UPDATE gestion_riesgos_legacy.tbriesgos
    SET hayerrorenriesgo = CASE idriesgo WHEN 3 THEN 'Sí' ELSE 'No' END`);
  // R001 is correct; R004 is very high without contingency plan.
  expect(await veredictos()).toEqual({ R001: null, R003: null, R004: SIN_CONTINGENCIA });

  await ejecutar(sql`
    DELETE FROM gestion_riesgos_legacy.tbriesgosplanmitigacionppal WHERE idriesgo = 5`);
  expect((await veredictos()).R004).toBe(
    `Es alto o muy alto y ningún plan de mitigación tiene acciones abiertas. ${SIN_CONTINGENCIA}`,
  );

  await ejecutar(sql`
    UPDATE gestion_riesgos_legacy.tbproyectosediciones
    SET propuestaesultimaedicion = -1 WHERE idedicion = 2`);
  expect((await veredictos()).R004).toBeNull();
});

it("comprueba el plan de contingencia de la última materialización", async () => {
  await ejecutar(sql`
    UPDATE gestion_riesgos_legacy.tbriesgos
    SET fechamaterializado = '2026-12-20', estado = 'Materializado' WHERE idriesgo = 3`);
  // Contingency plan 2 belongs to R001 in the previous edition; plan 3, to another risk.
  await ejecutar(sql`
    INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciappal
      (idcontingencia, idriesgo, codcontingencia) VALUES (2, 1, 'PC-01'), (3, 5, 'PC-02')`);
  const materializar = (id: number, plan: number | null) =>
    ejecutar(sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosmaterializaciones
        (id, idproyecto, codigoriesgo, fecha, idedicion, esmaterializacion, idplancontingencia)
      VALUES (${id}, 1, 'R001', '2026-12-20', 2, 'Sí', ${plan})`);
  const ajeno =
    "Está materializado y su plan de contingencia asociado no existe o es de otro riesgo.";

  for (const [id, plan, motivo] of [
    [1, 3, ajeno],
    [2, 2, null],
    [3, 999, ajeno],
    [4, 1, null],
    [5, 3, ajeno],
    [6, null, null],
  ] as const) {
    await materializar(id, plan);
    expect([plan, (await veredictos()).R001]).toEqual([plan, motivo]);
  }
});
