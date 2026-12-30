import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { REPARTO_PROPIO } from "../../src/server/seed-personas.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;

beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-29", REPARTO_PROPIO);

  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: createDb<Database>(bd.url, logger),
  });
});

afterEach(async () => {
  await app.close();
  await bd.cerrar();
});

const cabecerasCalidad = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioCalidad: true },
    { sub: String(REPARTO_PROPIO.calidad1.id), nombre: REPARTO_PROPIO.calidad1.nombre },
  ),
  "sec-fetch-site": "same-origin",
});

const cabecerasTecnicoAutorizado = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: String(REPARTO_PROPIO.tecnico1.id), nombre: REPARTO_PROPIO.tecnico1.nombre },
  ),
  "sec-fetch-site": "same-origin",
});

const cabecerasTecnicoAjeno = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: "999", nombre: "Persona Prueba99" },
  ),
  "sec-fetch-site": "same-origin",
});

const cabecerasVerComo = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioCalidad: true },
    {
      sub: String(REPARTO_PROPIO.calidad1.id),
      nombre: REPARTO_PROPIO.calidad1.nombre,
      suplantacion: {
        actor_id_lanzadera: "99",
        actor_nombre: "Persona Prueba09",
        modo: "ver",
      },
    },
  ),
  "sec-fetch-site": "same-origin",
});

describe("Fase 3 Slice 3B: CRUD de planes PM/PC, acciones y priorización (BD)", () => {
  it("crea, edita y elimina planes PM y PC con autocódigos, FichaRiesgoCompleta, IDENTITY nativo y borrado transaccional", async () => {
    // Incomplete risk cannot receive new plans (FichaRiesgoCompleta = No -> 400).
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgos SET mitigacion = NULL WHERE idriesgo = 4
    `.execute(bd.db);
    const resIncompleto = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/4/planes",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { tipo: "mitigacion", disparador: "Plan sobre riesgo incompleto" },
    });
    expect(resIncompleto.statusCode).toBe(400);
    expect(resIncompleto.json().error).toContain("ficha del riesgo");

    // Seeded R001 (id=3) already has PM-01 -> next PM code is PM02; already has PC-01 -> next PC code is PC02.
    const resPm = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/planes",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        tipo: "mitigacion",
        disparador: "Revisión semanal de entregas críticas",
      },
    });
    expect(resPm.statusCode).toBe(201);
    const pm = resPm.json();
    expect(pm.idPlan).toBeGreaterThan(2);
    expect(pm.codigo).toBe("PM02");
    expect(pm.estado).toBe("SinAcciones");
    expect(pm.fechaMaxProximaPublicacion).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Verify GR-153 + RegistrarActualizacionEdicion stamped on edition 3 (id=2).
    const {
      rows: [edAfterPm],
    } = await sql<{
      usuarioultimocambio: string | null;
      fechaultimocambio: Date | null;
    }>`
      SELECT usuarioultimocambio, fechaultimocambio
      FROM gestion_riesgos_legacy.tbproyectosediciones
      WHERE idedicion = 2
    `.execute(bd.db);
    expect(edAfterPm?.usuarioultimocambio).toBe(REPARTO_PROPIO.tecnico1.usuariored);
    expect(edAfterPm?.fechaultimocambio).not.toBeNull();

    // Update PM plan title.
    const resPmUpd = await app.inject({
      method: "PUT",
      url: `/api/gestiones/1/riesgos/3/planes/mitigacion/${pm.idPlan}`,
      headers: await cabecerasCalidad(),
      payload: { disparador: "Revisión quincenal reforzada con proveedor" },
    });
    expect(resPmUpd.statusCode).toBe(200);
    expect(resPmUpd.json().disparador).toBe("Revisión quincenal reforzada con proveedor");

    // Create PC plan on R001 (id=3) -> PC02.
    const resPc = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/planes",
      headers: await cabecerasCalidad(),
      payload: {
        tipo: "contingencia",
        disparador: "Retraso acumulado superior a quince días",
      },
    });
    expect(resPc.statusCode).toBe(201);
    const pc = resPc.json();
    expect(pc.codigo).toBe("PC02");
    expect(pc.estado).toBe("SinAcciones");

    // Add child action + annex to PC02, then delete PC02 -> transactionally deletes annex, action, and plan.
    const resAccPc = await app.inject({
      method: "POST",
      url: `/api/gestiones/1/riesgos/3/planes/contingencia/${pc.idPlan}/acciones`,
      headers: await cabecerasCalidad(),
      payload: {
        accion: "Desplegar entorno alternativo de validación",
        responsable: REPARTO_PROPIO.tecnico1.nombre,
        fechaInicio: null,
        fechaFinPrevista: null,
        fechaFinReal: null,
      },
    });
    expect(resAccPc.statusCode).toBe(201);
    const accPc = resAccPc.json();
    expect(accPc.codigo).toBe("AC001");
    expect(accPc.estadoPlan).toBe("Definido");

    await sql`
      INSERT INTO gestion_riesgos_legacy.tbanexos (idproyecto, idedicion, idriesgo, idaccioncontingencia, titulo)
      VALUES (1, 2, 3, ${accPc.idAccion}, 'Evidencia temporal de acción PC')
    `.execute(bd.db);

    const resDelPc = await app.inject({
      method: "DELETE",
      url: `/api/gestiones/1/riesgos/3/planes/contingencia/${pc.idPlan}`,
      headers: await cabecerasCalidad(),
    });
    expect(resDelPc.statusCode).toBe(200);
    expect(resDelPc.json()).toMatchObject({ eliminado: true, idPlan: pc.idPlan });

    const { rows: accRestantes } = await sql`
      SELECT idaccioncontingencia FROM gestion_riesgos_legacy.tbriesgosplancontingenciadetalle
      WHERE idcontingencia = ${pc.idPlan}
    `.execute(bd.db);
    expect(accRestantes).toHaveLength(0);

    const { rows: anexosRestantes } = await sql`
      SELECT idanexo FROM gestion_riesgos_legacy.tbanexos
      WHERE idaccioncontingencia = ${accPc.idAccion}
    `.execute(bd.db);
    expect(anexosRestantes).toHaveLength(0);
  });

  it("gestiona acciones PM/PC con responsables autorizados, reglas de fechas (#90 y PC materializado) y recálculo de ESTADOCalculado", async () => {
    // Create a clean PM plan on R004 (id=5) to test full ESTADOCalculado lifecycle.
    const resPlan = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/5/planes",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { tipo: "mitigacion", disparador: "Plan de pruebas integradas" },
    });
    expect(resPlan.statusCode).toBe(201);
    const idPlan = resPlan.json().idPlan as number;

    // 1. Unauthorized responsible -> 400.
    const resRespBad = await app.inject({
      method: "POST",
      url: `/api/gestiones/1/riesgos/5/planes/mitigacion/${idPlan}/acciones`,
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        accion: "Acción con responsable no autorizado",
        responsable: "Persona Prueba99",
      },
    });
    expect(resRespBad.statusCode).toBe(400);
    expect(resRespBad.json().error).toContain("responsables autorizados");

    // 2. fechaInicio earlier than MIN(fechaedicion) (#90, Ed. 2 is 2026-10-15) -> 400.
    const resAntesBase = await app.inject({
      method: "POST",
      url: `/api/gestiones/1/riesgos/5/planes/mitigacion/${idPlan}/acciones`,
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        accion: "Acción anterior a primera edición",
        responsable: REPARTO_PROPIO.tecnico1.nombre,
        fechaInicio: "2026-01-10",
        fechaFinPrevista: "2026-12-31",
      },
    });
    expect(resAntesBase.statusCode).toBe(400);
    expect(resAntesBase.json().error).toContain("primera edición");

    // 3. Create action without dates -> Definido.
    const resDefinida = await app.inject({
      method: "POST",
      url: `/api/gestiones/1/riesgos/5/planes/mitigacion/${idPlan}/acciones`,
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        accion: "Preparar batería de casos de integración",
        responsable: REPARTO_PROPIO.tecnico1.nombre,
      },
    });
    expect(resDefinida.statusCode).toBe(201);
    expect(resDefinida.json()).toMatchObject({
      codigo: "AC001",
      estadoAccion: "Definida",
      estadoPlan: "Definido",
      necesitaReplanificacion: false,
    });
    const idAccion = resDefinida.json().idAccion as number;

    // 4. Update with fechaFinPrevista only -> Planificado (and past date marks necesitaReplanificacion).
    const resPlanif = await app.inject({
      method: "PUT",
      url: `/api/gestiones/1/riesgos/5/planes/mitigacion/${idPlan}/acciones/${idAccion}`,
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        accion: "Preparar batería de casos de integración",
        responsable: REPARTO_PROPIO.tecnico2.nombre,
        fechaInicio: null,
        fechaFinPrevista: "2026-12-01",
        fechaFinReal: null,
      },
    });
    expect(resPlanif.statusCode).toBe(200);
    expect(resPlanif.json()).toMatchObject({
      estadoAccion: "Planificada",
      estadoPlan: "Planificado",
      necesitaReplanificacion: true,
    });

    // 5. Update with fechaInicio + fechaFinPrevista -> Activo.
    const resActiva = await app.inject({
      method: "PUT",
      url: `/api/gestiones/1/riesgos/5/planes/mitigacion/${idPlan}/acciones/${idAccion}`,
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        accion: "Preparar batería de casos de integración",
        responsable: REPARTO_PROPIO.tecnico2.nombre,
        fechaInicio: "2026-12-10",
        fechaFinPrevista: "2027-01-15",
        fechaFinReal: null,
      },
    });
    expect(resActiva.statusCode).toBe(200);
    expect(resActiva.json()).toMatchObject({
      estadoAccion: "Activa",
      estadoPlan: "Activo",
      necesitaReplanificacion: false,
    });

    // 6. Update with fechaFinReal <= today -> Finalizado.
    const resFinal = await app.inject({
      method: "PUT",
      url: `/api/gestiones/1/riesgos/5/planes/mitigacion/${idPlan}/acciones/${idAccion}`,
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        accion: "Preparar batería de casos de integración",
        responsable: REPARTO_PROPIO.tecnico2.nombre,
        fechaInicio: "2026-12-10",
        fechaFinPrevista: "2027-01-15",
        fechaFinReal: "2026-12-20",
      },
    });
    expect(resFinal.statusCode).toBe(200);
    expect(resFinal.json()).toMatchObject({
      estadoAccion: "Finalizada",
      estadoPlan: "Finalizado",
    });

    // 7. Delete sole action -> parent plan reverts to SinAcciones.
    const resDelAcc = await app.inject({
      method: "DELETE",
      url: `/api/gestiones/1/riesgos/5/planes/mitigacion/${idPlan}/acciones/${idAccion}`,
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resDelAcc.statusCode).toBe(200);
    expect(resDelAcc.json()).toMatchObject({
      eliminado: true,
      estadoPlan: "SinAcciones",
    });

    // 8. PC action respects fechaMaterializado on R001 (id=3).
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgos
      SET fechamaterializado = '2026-12-18 00:00:00'
      WHERE idriesgo = 3
    `.execute(bd.db);

    const resPcAntesMat = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/planes/contingencia/1/acciones",
      headers: await cabecerasCalidad(),
      payload: {
        accion: "Acción PC anterior a materialización",
        responsable: REPARTO_PROPIO.tecnico1.nombre,
        fechaInicio: "2026-12-15",
        fechaFinPrevista: "2027-01-10",
      },
    });
    expect(resPcAntesMat.statusCode).toBe(400);
    expect(resPcAntesMat.json().error).toContain("materialización");
  });

  it("prioriza riesgos activos (excluyendo retirados), expone prioridad anterior sin autorrellenar, modo cierre E04-6 y guarda en transacción", async () => {
    // Retire R003 (id=4) and clear R004 (id=5) current priority so we verify exclusion and non-autofill.
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgos
      SET estado = 'Retirado', fecharetirado = '2026-12-20 00:00:00'
      WHERE idriesgo = 4
    `.execute(bd.db);
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgos
      SET priorizacion = NULL
      WHERE idriesgo = 3
    `.execute(bd.db);
    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET propuestaesultimaedicion = -1
      WHERE idedicion = 2
    `.execute(bd.db);

    // GET /priorizacion excludes retired R003, shows R001 priorizacion=null (never auto-filled) with priorizacionEdicionAnterior=1, and exposes E04-6 flag.
    const resGet = await app.inject({
      url: "/api/gestiones/1/priorizacion",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resGet.statusCode).toBe(200);
    const datos = resGet.json();
    expect(datos.totalActivos).toBe(2);
    expect(datos.edicion.propuestaEsUltimaEdicion).toBe(true);
    const r001 = datos.riesgos.find((r: { codigo: string }) => r.codigo === "R001");
    expect(r001.priorizacion).toBeNull();
    expect(r001.priorizacionEdicionAnterior).toBe(1);
    expect(datos.riesgos.some((r: { codigo: string }) => r.codigo === "R003")).toBe(false);

    // Reject duplicate priorities (400).
    const resDup = await app.inject({
      method: "PUT",
      url: "/api/gestiones/1/priorizacion",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        priorizaciones: [
          { idRiesgo: 3, priorizacion: 1 },
          { idRiesgo: 5, priorizacion: 1 },
        ],
      },
    });
    expect(resDup.statusCode).toBe(400);

    // Save valid 1..N permutation atomically.
    const resOk = await app.inject({
      method: "PUT",
      url: "/api/gestiones/1/priorizacion",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        priorizaciones: [
          { idRiesgo: 5, priorizacion: 1 },
          { idRiesgo: 3, priorizacion: 2 },
        ],
      },
    });
    expect(resOk.statusCode).toBe(200);
    expect(resOk.json()).toMatchObject({
      idEdicion: 2,
      actualizados: 2,
      totalActivos: 2,
    });

    const { rows: prioRows } = await sql<{ idriesgo: number; priorizacion: number | null }>`
      SELECT idriesgo, priorizacion FROM gestion_riesgos_legacy.tbriesgos
      WHERE idriesgo IN (3, 5)
      ORDER BY idriesgo
    `.execute(bd.db);
    expect(prioRows).toEqual([
      { idriesgo: 3, priorizacion: 2 },
      { idriesgo: 5, priorizacion: 1 },
    ]);
  });

  it("deniega 403 a técnico ajeno y Ver como, y 409 en edición publicada", async () => {
    const resAjeno = await app.inject({
      url: "/api/gestiones/1/priorizacion",
      headers: await cabecerasTecnicoAjeno(),
    });
    expect(resAjeno.statusCode).toBe(403);

    const resVerComo = await app.inject({
      method: "PUT",
      url: "/api/gestiones/1/priorizacion",
      headers: await cabecerasVerComo(),
      payload: { priorizaciones: [] },
    });
    expect(resVerComo.statusCode).toBe(403);

    // Risk id=1 belongs to published edition 2 -> 409.
    const resPub = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/1/planes",
      headers: await cabecerasCalidad(),
      payload: { tipo: "mitigacion", disparador: "Plan en edición publicada" },
    });
    expect(resPub.statusCode).toBe(409);
  });
});
