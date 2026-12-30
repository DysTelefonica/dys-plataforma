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

describe("Fase 4 Slice 4B: Materializaciones y Modal Unificado Decisión NC (BD)", () => {
  it("materializa atómicamente con validación de PC, edita vigente, rechaza editar histórica, rehabilita alternando 'No' y permite re-materializar", async () => {
    // R001 (id=3) in active edition 3 (id=2) has PC-01 (idcontingencia=1).
    // 1. Invalid contingency plan (not belonging to idRiesgo=3) -> 400.
    const resPcAjeno = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/materializaciones",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { fecha: "2026-12-20", idPlanContingencia: 999 },
    });
    expect(resPcAjeno.statusCode).toBe(400);

    // 2. Unauthorized Técnico -> 403.
    const resAjeno = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/materializaciones",
      headers: await cabecerasTecnicoAjeno(),
      payload: { fecha: "2026-12-20", idPlanContingencia: 1 },
    });
    expect(resAjeno.statusCode).toBe(403);

    // 3. Valid materialization -> 201, atomic update on tbriesgos + insert on tbriesgosmaterializaciones via IDENTITY + edition updated.
    const resMat1 = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/materializaciones",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { fecha: "2026-12-20", idPlanContingencia: 1 },
    });
    expect(resMat1.statusCode).toBe(201);
    const mat1 = resMat1.json();
    expect(mat1).toMatchObject({
      idRiesgo: 3,
      idEdicion: 2,
      codigoRiesgo: "R001",
      estado: "Materializado",
      fechaMaterializado: "2026-12-20",
      esMaterializacion: true,
      idPlanContingencia: 1,
      requierePlanContingencia: true,
    });
    expect(mat1.idMaterializacion).toBeGreaterThan(0);

    // Consecutive materialize rejected -> 409.
    const resDup = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/materializaciones",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { fecha: "2026-12-21", idPlanContingencia: 1 },
    });
    expect(resDup.statusCode).toBe(409);

    // Cannot materialize an accepted risk (R003 id=4 is Aceptado) -> 409.
    const resAceptado = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/4/materializaciones",
      headers: await cabecerasCalidad(),
      payload: { fecha: "2026-12-21" },
    });
    expect(resAceptado.statusCode).toBe(409);

    // 4. Edit current (latest 'Sí') materialization -> 200, updates both tbriesgosmaterializaciones and tbriesgos.fechamaterializado.
    const resEdit1 = await app.inject({
      method: "PATCH",
      url: `/api/gestiones/1/riesgos/3/materializaciones/${mat1.idMaterializacion}`,
      headers: await cabecerasTecnicoAutorizado(),
      payload: { fecha: "2026-12-22", idPlanContingencia: null },
    });
    expect(resEdit1.statusCode).toBe(200);
    expect(resEdit1.json()).toMatchObject({
      idMaterializacion: mat1.idMaterializacion,
      fechaMaterializado: "2026-12-22",
      idPlanContingencia: null,
    });

    const {
      rows: [riesgoTrasEdit],
    } = await sql<{ fechamaterializado: Date | null; estado: string | null }>`
      SELECT fechamaterializado, estado FROM gestion_riesgos_legacy.tbriesgos WHERE idriesgo = 3
    `.execute(bd.db);
    expect(riesgoTrasEdit?.estado).toBe("Materializado");
    expect(riesgoTrasEdit?.fechamaterializado?.toISOString().slice(0, 10)).toBe("2026-12-22");

    // 5. Un-materialize / re-enable risk -> 200, clears fechamaterializado, recalculates estado (Activo via PM-01), inserts 'No' row.
    const resQuitar = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/materializaciones/quitar",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {},
    });
    expect(resQuitar.statusCode).toBe(200);
    expect(resQuitar.json()).toMatchObject({
      estado: "Activo",
      fechaMaterializado: null,
      esMaterializacion: false,
      idPlanContingencia: null,
      requierePlanContingencia: true,
    });

    // Second un-materialize rejected -> 409.
    const resQuitar2 = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/materializaciones/quitar",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {},
    });
    expect(resQuitar2.statusCode).toBe(409);

    // 6. Re-materialize risk (strict alternation 'Sí' -> 'No' -> 'Sí') -> 201.
    const resMat2 = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/materializaciones",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { fecha: "2026-12-28", idPlanContingencia: 1 },
    });
    expect(resMat2.statusCode).toBe(201);
    const mat2 = resMat2.json();
    expect(mat2.idMaterializacion).toBeGreaterThan(mat1.idMaterializacion);

    // 7. Reject editing older 'Sí' row (mat1) when mat2 is the latest 'Sí' -> 409!
    const resEditVieja = await app.inject({
      method: "PATCH",
      url: `/api/gestiones/1/riesgos/3/materializaciones/${mat1.idMaterializacion}`,
      headers: await cabecerasTecnicoAutorizado(),
      payload: { fecha: "2026-12-23", idPlanContingencia: 1 },
    });
    expect(resEditVieja.statusCode).toBe(409);

    // Verify alternation sequence in DB: 'Sí', 'No', 'Sí'
    const { rows: historial } = await sql<{ esmaterializacion: string }>`
      SELECT esmaterializacion
      FROM gestion_riesgos_legacy.tbriesgosmaterializaciones
      WHERE idproyecto = 1 AND codigoriesgo = 'R001'
      ORDER BY id ASC
    `.execute(bd.db);
    expect(historial.map((h) => h.esmaterializacion)).toEqual(["Sí", "No", "Sí"]);

    // 8. Proposing retirement on a Materializado risk atomically un-materializes it with 'No' row (`Form_FormRiesgoRetirado.cls:171-180`).
    const resRetirar = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/retirada",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        fechaRetirado: "2026-12-29",
        justificacion: "Superado tras la entrega final del suministrador.",
      },
    });
    expect(resRetirar.statusCode).toBe(200);
    expect(resRetirar.json()).toMatchObject({ estado: "RetiradoSinVisar" });

    const { rows: historialFinal } = await sql<{ esmaterializacion: string }>`
      SELECT esmaterializacion
      FROM gestion_riesgos_legacy.tbriesgosmaterializaciones
      WHERE idproyecto = 1 AND codigoriesgo = 'R001'
      ORDER BY id ASC
    `.execute(bd.db);
    expect(historialFinal.map((h) => h.esmaterializacion)).toEqual(["Sí", "No", "Sí", "No"]);

    const {
      rows: [riesgoRetirado],
    } = await sql<{ fechamaterializado: Date | null }>`
      SELECT fechamaterializado FROM gestion_riesgos_legacy.tbriesgos WHERE idriesgo = 3
    `.execute(bd.db);
    expect(riesgoRetirado?.fechamaterializado).toBeNull();
  });

  it("ejecuta el flujo completo del Modal Unificado de Decisión NC (GR-086): no-nc, vincular-nc, revocar en fechadecison sin tocar tbriesgosnc ni noconformidades_legacy", async () => {
    // Seed read-only NCs in noconformidades_legacy.tbnoconformidades (one active, one deleted).
    await sql`
      INSERT INTO noconformidades_legacy.tbnoconformidades
        (idnoconformidad, codigonoconformidad, esnoconformidad, expediente, proyecto, descripcion, fechaapertura, borrado, idexpediente, idproyecto, estado, cerrada)
      VALUES
        (701, 'NC-PRUEBA-001', -1, 'EXP-PRUEBA-01', 'Proyecto Prueba Uno', 'Incidencia en entrega de componentes', '2026-12-18 00:00:00', 0, 1, 1, 'Abierta', 'No'),
        (702, 'NC-PRUEBA-BORRADA', -1, 'EXP-PRUEBA-01', 'Proyecto Prueba Uno', 'NC eliminada', '2026-12-10 00:00:00', -1, 1, 1, 'Cerrada', 'Sí')
    `.execute(bd.db);

    // Materialize R001 (id=3), un-materialize, and materialize again so we have 2 'Sí' rows and 1 'No' row.
    const mat1 = (
      await app.inject({
        method: "POST",
        url: "/api/gestiones/1/riesgos/3/materializaciones",
        headers: await cabecerasCalidad(),
        payload: { fecha: "2026-12-20", idPlanContingencia: 1 },
      })
    ).json();
    const quitar1 = (
      await app.inject({
        method: "POST",
        url: "/api/gestiones/1/riesgos/3/materializaciones/quitar",
        headers: await cabecerasCalidad(),
        payload: {},
      })
    ).json();
    const mat2 = (
      await app.inject({
        method: "POST",
        url: "/api/gestiones/1/riesgos/3/materializaciones",
        headers: await cabecerasCalidad(),
        payload: { fecha: "2026-12-25", idPlanContingencia: 1 },
      })
    ).json();

    // 1. Técnico is blocked with 403 on GET /decision and PUT /decision.
    expect(
      (
        await app.inject({
          url: "/api/gestiones/1/riesgos/3/materializaciones/decision",
          headers: await cabecerasTecnicoAutorizado(),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `/api/gestiones/1/riesgos/3/materializaciones/${mat1.idMaterializacion}/decision`,
          headers: await cabecerasTecnicoAutorizado(),
          payload: { accion: "no-nc" },
        })
      ).statusCode,
    ).toBe(403);

    // 2. Calidad GET /decision returns persisted rows, idInicial = first undecided 'Sí' (mat1), and non-deleted NC 701 (not 702).
    const resCtx = await app.inject({
      url: "/api/gestiones/1/riesgos/3/materializaciones/decision",
      headers: await cabecerasCalidad(),
    });
    expect(resCtx.statusCode).toBe(200);
    const ctx = resCtx.json();
    expect(ctx.idInicial).toBe(mat1.idMaterializacion);
    expect(ctx.ncsDisponibles.map((n: { idNoConformidad: number }) => n.idNoConformidad)).toEqual([
      701,
    ]);
    expect(ctx.ncsDisponibles[0].delMismoProyecto).toBe(true);

    // Requesting explicit idMat=mat2 preselects mat2.
    const resCtxPre = await app.inject({
      url: `/api/gestiones/1/riesgos/3/materializaciones/decision?idMat=${mat2.idMaterializacion}`,
      headers: await cabecerasCalidad(),
    });
    expect(resCtxPre.json().idInicial).toBe(mat2.idMaterializacion);

    // /api/tareas lists ONLY the 2 'Sí' rows (NOT the 'No' row!).
    const resTareasAntes = await app.inject({
      url: "/api/tareas?alcance=mias",
      headers: await cabecerasCalidad(),
    });
    const catMatAntes = resTareasAntes
      .json()
      .categorias.find((c: { clave: string }) => c.clave === "RIESGOSMATERIALIZADOSPORDECIDIR");
    expect(
      catMatAntes.elementos.map((e: { idMaterializacion: number }) => e.idMaterializacion),
    ).toEqual([mat1.idMaterializacion, mat2.idMaterializacion]);

    // 3. Reject deciding on the 'No' row -> 400.
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `/api/gestiones/1/riesgos/3/materializaciones/${quitar1.idMaterializacion}/decision`,
          headers: await cabecerasCalidad(),
          payload: { accion: "no-nc" },
        })
      ).statusCode,
    ).toBe(400);

    // 4. Reject linking to deleted NC (702) or nonexistent NC (9999) -> 400.
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `/api/gestiones/1/riesgos/3/materializaciones/${mat1.idMaterializacion}/decision`,
          headers: await cabecerasCalidad(),
          payload: { accion: "vincular-nc", idNc: 702 },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `/api/gestiones/1/riesgos/3/materializaciones/${mat1.idMaterializacion}/decision`,
          headers: await cabecerasCalidad(),
          payload: { accion: "vincular-nc", idNc: 9999 },
        })
      ).statusCode,
    ).toBe(400);

    // 5. Action "no-nc" on mat1 -> paranc='No', idnc=NULL, fechadecison=today.
    const resNoNc = await app.inject({
      method: "PUT",
      url: `/api/gestiones/1/riesgos/3/materializaciones/${mat1.idMaterializacion}/decision`,
      headers: await cabecerasCalidad(),
      payload: { accion: "no-nc" },
    });
    expect(resNoNc.statusCode).toBe(200);
    expect(resNoNc.json()).toMatchObject({
      idMaterializacion: mat1.idMaterializacion,
      idNc: null,
      paraNc: "No",
      estadoDecision: "no-nc",
    });
    expect(resNoNc.json().fechaDecision).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Now GET /decision without idMat preselects mat2 (first remaining undecided 'Sí' row)!
    const resCtxDespuesNoNc = await app.inject({
      url: "/api/gestiones/1/riesgos/3/materializaciones/decision",
      headers: await cabecerasCalidad(),
    });
    expect(resCtxDespuesNoNc.json().idInicial).toBe(mat2.idMaterializacion);

    // 6. Action "vincular-nc" on mat2 with NC 701 -> paranc='Sí', idnc=701, fechadecison=today.
    const resVincular = await app.inject({
      method: "PUT",
      url: `/api/gestiones/1/riesgos/3/materializaciones/${mat2.idMaterializacion}/decision`,
      headers: await cabecerasCalidad(),
      payload: { accion: "vincular-nc", idNc: 701 },
    });
    expect(resVincular.statusCode).toBe(200);
    expect(resVincular.json()).toMatchObject({
      idMaterializacion: mat2.idMaterializacion,
      idNc: 701,
      codigoNc: "NC-PRUEBA-001",
      paraNc: "Sí",
      estadoDecision: "vinculada",
    });

    // Verify literal legacy column `fechadecison` in DB.
    const {
      rows: [filaMat2],
    } = await sql<{ idnc: number | null; paranc: string | null; fechadecison: Date | null }>`
      SELECT idnc, paranc, fechadecison
      FROM gestion_riesgos_legacy.tbriesgosmaterializaciones
      WHERE id = ${mat2.idMaterializacion}
    `.execute(bd.db);
    expect(filaMat2?.idnc).toBe(701);
    expect(filaMat2?.paranc).toBe("Sí");
    expect(filaMat2?.fechadecison).not.toBeNull();

    // /api/tareas now has 0 pending materializations!
    const resTareasDespues = await app.inject({
      url: "/api/tareas?alcance=mias",
      headers: await cabecerasCalidad(),
    });
    const catMatDespues = resTareasDespues
      .json()
      .categorias.find((c: { clave: string }) => c.clave === "RIESGOSMATERIALIZADOSPORDECIDIR");
    expect(catMatDespues.total).toBe(0);

    // 7. Action "revocar" on mat2 -> idnc=NULL, paranc=NULL, fechadecison=NULL.
    const resRevocar = await app.inject({
      method: "PUT",
      url: `/api/gestiones/1/riesgos/3/materializaciones/${mat2.idMaterializacion}/decision`,
      headers: await cabecerasCalidad(),
      payload: { accion: "revocar" },
    });
    expect(resRevocar.statusCode).toBe(200);
    expect(resRevocar.json()).toEqual({
      idMaterializacion: mat2.idMaterializacion,
      idRiesgo: 3,
      idNc: null,
      codigoNc: null,
      paraNc: null,
      fechaDecision: null,
      estadoDecision: "pendiente",
    });

    const {
      rows: [filaMat2Rev],
    } = await sql<{ idnc: number | null; paranc: string | null; fechadecison: Date | null }>`
      SELECT idnc, paranc, fechadecison
      FROM gestion_riesgos_legacy.tbriesgosmaterializaciones
      WHERE id = ${mat2.idMaterializacion}
    `.execute(bd.db);
    expect(filaMat2Rev).toEqual({ idnc: null, paranc: null, fechadecison: null });

    // 8. CRITICAL SAFETY BOUNDARY: tbriesgosnc MUST remain completely untouched (0 rows)!
    const {
      rows: [cntRiesgosNc],
    } = await sql<{ total: string }>`
      SELECT COUNT(*)::text AS total FROM gestion_riesgos_legacy.tbriesgosnc
    `.execute(bd.db);
    expect(Number(cntRiesgosNc?.total)).toBe(0);
  });
});
