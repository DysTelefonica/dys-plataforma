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

describe("Fase 4 Slice 4A: Aceptación, Retirada y Biblioteca CRUD (BD)", () => {
  it("ejecuta el ciclo completo de aceptación: proponer, rechazar con días sin respuesta, exigir nueva justificación, aprobar, quitar aprobación y cancelar", async () => {
    // R004 (id=5) is active in edition 3 (id=2).
    const resProponer = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/5/aceptacion",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        justificacion: "El impacto residual queda cubierto por el margen del contrato.",
        fecha: "2026-12-26",
      },
    });
    expect(resProponer.statusCode).toBe(200);
    expect(resProponer.json()).toMatchObject({
      idRiesgo: 5,
      estado: "AceptadoSinVisar",
      mitigacion: "Aceptar",
    });

    // Técnico cannot visa (403).
    const resVisarTecnico = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/5/aceptacion/visar",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { accion: "aprobar", fecha: "2026-12-28" },
    });
    expect(resVisarTecnico.statusCode).toBe(403);

    // Calidad rejects acceptance -> AceptadoRechazado + diassinrespuestacalidadaceptacion populated.
    const resRechazar = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/5/aceptacion/visar",
      headers: await cabecerasCalidad(),
      payload: { accion: "rechazar", fecha: "2026-12-28" },
    });
    expect(resRechazar.statusCode).toBe(200);
    expect(resRechazar.json()).toMatchObject({ estado: "AceptadoRechazado" });

    const {
      rows: [filaTrasRechazo],
    } = await sql<{
      diassinrespuestacalidadaceptacion: string | null;
      fecharechazoaceptacionporcalidad: Date | null;
    }>`
      SELECT diassinrespuestacalidadaceptacion, fecharechazoaceptacionporcalidad
      FROM gestion_riesgos_legacy.tbriesgos WHERE idriesgo = 5
    `.execute(bd.db);
    expect(filaTrasRechazo?.fecharechazoaceptacionporcalidad).not.toBeNull();
    expect(filaTrasRechazo?.diassinrespuestacalidadaceptacion).toMatch(/^\d+$/);

    // Re-propose with identical justification -> 400.
    const resMismaJust = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/5/aceptacion",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        justificacion: "El impacto residual queda cubierto por el margen del contrato.",
        fecha: "2026-12-29",
      },
    });
    expect(resMismaJust.statusCode).toBe(400);

    // Re-propose with updated justification -> AceptadoSinVisar.
    const resReproponer = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/5/aceptacion",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        justificacion: "Justificación revisada con validación económica y de planificación.",
        fecha: "2026-12-29",
      },
    });
    expect(resReproponer.statusCode).toBe(200);
    expect(resReproponer.json()).toMatchObject({ estado: "AceptadoSinVisar" });

    // Calidad approves acceptance -> Aceptado & requiereplancontingencia = "No".
    const resAprobar = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/5/aceptacion/visar",
      headers: await cabecerasCalidad(),
      payload: { accion: "aprobar", fecha: "2026-12-29" },
    });
    expect(resAprobar.statusCode).toBe(200);
    expect(resAprobar.json()).toMatchObject({
      estado: "Aceptado",
      requierePlanContingencia: false,
    });

    // Calidad undoes approval -> AceptadoSinVisar.
    const resDeshacer = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/5/aceptacion/visar",
      headers: await cabecerasCalidad(),
      payload: { accion: "quitar-aprobacion" },
    });
    expect(resDeshacer.statusCode).toBe(200);
    expect(resDeshacer.json()).toMatchObject({ estado: "AceptadoSinVisar" });

    // Técnico cancels acceptance and switches mitigation -> clears fields & recalculates state.
    const resCancelar = await app.inject({
      method: "DELETE",
      url: "/api/gestiones/1/riesgos/5/aceptacion",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { nuevaMitigacion: "Mitigar" },
    });
    expect(resCancelar.statusCode).toBe(200);
    expect(resCancelar.json()).toMatchObject({
      mitigacion: "Mitigar",
      estado: "Activo",
      requierePlanContingencia: true,
    });

    const {
      rows: [filaCancelada],
    } = await sql<{
      justificacionaceptacionriesgo: string | null;
      fechamitigacionaceptar: Date | null;
      fechaaprobacionaceptacionporcalidad: Date | null;
      fecharechazoaceptacionporcalidad: Date | null;
      diassinrespuestacalidadaceptacion: string | null;
    }>`
      SELECT justificacionaceptacionriesgo, fechamitigacionaceptar,
             fechaaprobacionaceptacionporcalidad, fecharechazoaceptacionporcalidad,
             diassinrespuestacalidadaceptacion
      FROM gestion_riesgos_legacy.tbriesgos WHERE idriesgo = 5
    `.execute(bd.db);
    expect(filaCancelada).toEqual({
      justificacionaceptacionriesgo: null,
      fechamitigacionaceptar: null,
      fechaaprobacionaceptacionporcalidad: null,
      fecharechazoaceptacionporcalidad: null,
      diassinrespuestacalidadaceptacion: null,
    });
  });

  it("ejecuta el ciclo completo de retirada: proponer, aprobar cerrando acciones PM/PC abiertas, deshacer sin reabrir acciones y reactivar", async () => {
    // R001 (id=3) in edition 3 (id=2, fechaedicion = 2026-12-14) has:
    // - PM-01 (id=1) with AM-01 (closed) and AM-02 (open)
    // - PC-01 (id=1) with AC-01 (open, fechainicio=null) and AC-02 (open, fechainicio=null)

    // Date earlier than edition date -> 400.
    const resFechaAntes = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/retirada",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        fechaRetirado: "2026-12-01",
        justificacion: "Fecha anterior a edición",
      },
    });
    expect(resFechaAntes.statusCode).toBe(400);

    // Valid proposal -> RetiradoSinVisar + edition updated.
    const resPropRet = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/retirada",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        fechaRetirado: "2026-12-28",
        justificacion: "Entrega del suministrador completada y aceptada.",
      },
    });
    expect(resPropRet.statusCode).toBe(200);
    expect(resPropRet.json()).toMatchObject({
      estado: "RetiradoSinVisar",
      requierePlanContingencia: false,
    });

    // Calidad approves retirement -> closes all 3 open actions (AM-02, AC-01, AC-02) in one transaction!
    const resAprobRet = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/retirada/visar",
      headers: await cabecerasCalidad(),
      payload: { accion: "aprobar", fecha: "2026-12-29" },
    });
    expect(resAprobRet.statusCode).toBe(200);
    expect(resAprobRet.json()).toMatchObject({
      estado: "Retirado",
      accionesCerradas: 3,
      requierePlanContingencia: false,
    });

    const { rows: pmAbiertas } = await sql`
      SELECT idaccionmitigacion, fechainicio, fechafinprevista, fechafinreal, estado
      FROM gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle
      WHERE idmitigacion = 1 AND fechafinreal IS NULL
    `.execute(bd.db);
    expect(pmAbiertas).toHaveLength(0);

    const { rows: pcAcciones } = await sql<{
      fechainicio: Date | null;
      fechafinprevista: Date | null;
      fechafinreal: Date | null;
      estado: string | null;
    }>`
      SELECT fechainicio, fechafinprevista, fechafinreal, estado
      FROM gestion_riesgos_legacy.tbriesgosplancontingenciadetalle
      WHERE idcontingencia = 1
    `.execute(bd.db);
    expect(pcAcciones).toHaveLength(2);
    for (const acc of pcAcciones) {
      expect(acc.fechainicio).not.toBeNull();
      expect(acc.fechafinprevista).not.toBeNull();
      expect(acc.fechafinreal).not.toBeNull();
      expect(acc.estado).toBe("Finalizada");
    }

    // Undoing approval reverts to RetiradoSinVisar and does NOT reopen closed actions (`Riesgo.cls:6254-6328`).
    const resQuitarAprob = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/3/retirada/visar",
      headers: await cabecerasCalidad(),
      payload: { accion: "quitar-aprobacion" },
    });
    expect(resQuitarAprob.statusCode).toBe(200);
    expect(resQuitarAprob.json()).toMatchObject({ estado: "RetiradoSinVisar" });

    const { rows: pcSigueCerrada } = await sql`
      SELECT idaccioncontingencia FROM gestion_riesgos_legacy.tbriesgosplancontingenciadetalle
      WHERE idcontingencia = 1 AND fechafinreal IS NULL
    `.execute(bd.db);
    expect(pcSigueCerrada).toHaveLength(0);

    // Re-enable risk (DELETE /retirada) -> clears retirement fields & recalculates state (Cerrado since all PM actions are finished).
    const resReactivar = await app.inject({
      method: "DELETE",
      url: "/api/gestiones/1/riesgos/3/retirada",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resReactivar.statusCode).toBe(200);
    expect(resReactivar.json()).toMatchObject({
      estado: "Cerrado",
      requierePlanContingencia: true,
    });
  });

  it("gestiona CRUD de biblioteca de riesgos, protección R-PR-30, uso en proyectos y filtro activo GR-104", async () => {
    // Insert reserved R-PR-30 row to verify edit/delete protection.
    const {
      rows: [rpr30],
    } = await sql<{ idriesgotipo: number }>`
      INSERT INTO gestion_riesgos_legacy.tbbibliotecariesgos (codigo, tipo, familia, descripcion, usuario, activo)
      VALUES ('R-PR-30', 'Especial', 'General', 'Pendiente de retipificación por Calidad', 'Persona Prueba03', 'Sí')
      RETURNING idriesgotipo
    `.execute(bd.db);
    const idRpr30 = rpr30?.idriesgotipo ?? 0;
    expect(idRpr30).toBeGreaterThan(0);

    // 1. Create new Biblioteca item -> auto-generates R-PR-31 (skipping/after R-PR-30) via IDENTITY.
    const resCrear = await app.inject({
      method: "POST",
      url: "/api/biblioteca",
      headers: await cabecerasCalidad(),
      payload: {
        familia: "Seguridad",
        tipo: "Técnico",
        descripcion: "Retraso por auditoría de ciberseguridad externa",
        activo: "Sí",
      },
    });
    expect(resCrear.statusCode).toBe(201);
    const creado = resCrear.json();
    expect(creado.codigo).toBe("R-PR-31");
    expect(creado.activo).toBe(true);
    expect(creado.usuario).toBe(REPARTO_PROPIO.calidad1.nombre);

    // 2. Duplicate description (case-insensitive) -> 409.
    const resDup = await app.inject({
      method: "POST",
      url: "/api/biblioteca",
      headers: await cabecerasCalidad(),
      payload: {
        familia: "Seguridad",
        descripcion: "  RETRASO POR AUDITORÍA DE CIBERSEGURIDAD EXTERNA ",
        activo: "Sí",
      },
    });
    expect(resDup.statusCode).toBe(409);

    // 3. Edit created item to inactive ("No") -> excluded from /riesgos/opciones picker (GR-104).
    const resEditar = await app.inject({
      method: "PUT",
      url: `/api/biblioteca/${creado.idRiesgoTipo}`,
      headers: await cabecerasCalidad(),
      payload: {
        familia: "Seguridad",
        tipo: "Cumplimiento",
        descripcion: "Retraso por auditoría de ciberseguridad externa (revisado)",
        activo: "No",
      },
    });
    expect(resEditar.statusCode).toBe(200);
    expect(resEditar.json()).toMatchObject({
      codigo: "R-PR-31",
      activo: false,
      tipo: "Cumplimiento",
    });

    const resOpciones = await app.inject({
      url: "/api/gestiones/1/riesgos/opciones",
      headers: await cabecerasCalidad(),
    });
    expect(resOpciones.statusCode).toBe(200);
    const codigosPicker = (resOpciones.json().biblioteca as { codigo: string }[]).map(
      (b) => b.codigo,
    );
    expect(codigosPicker).not.toContain("R-PR-31");
    expect(codigosPicker).toContain("BIB-001");

    // 4. Usage check on BIB-001 (id=1, referenced in R001) -> blocks DELETE with 409.
    const resUsoBib1 = await app.inject({
      url: "/api/biblioteca/1/uso",
      headers: await cabecerasCalidad(),
    });
    expect(resUsoBib1.statusCode).toBe(200);
    expect(resUsoBib1.json()).toMatchObject({
      codigo: "BIB-001",
      esReservadoRetipificacion: false,
      usadoEnRiesgos: 2,
    });
    expect(resUsoBib1.json().proyectos).toHaveLength(1);

    const resDelUsado = await app.inject({
      method: "DELETE",
      url: "/api/biblioteca/1",
      headers: await cabecerasCalidad(),
    });
    expect(resDelUsado.statusCode).toBe(409);

    // 5. R-PR-30 edit and delete are strictly blocked (409).
    const resEditRpr30 = await app.inject({
      method: "PUT",
      url: `/api/biblioteca/${idRpr30}`,
      headers: await cabecerasCalidad(),
      payload: { familia: "Otra", descripcion: "Intento cambio", activo: "Sí" },
    });
    expect(resEditRpr30.statusCode).toBe(409);

    const resDelRpr30 = await app.inject({
      method: "DELETE",
      url: `/api/biblioteca/${idRpr30}`,
      headers: await cabecerasCalidad(),
    });
    expect(resDelRpr30.statusCode).toBe(409);

    // 6. Delete unused R-PR-31 -> 200 and removed from table.
    const resDelOk = await app.inject({
      method: "DELETE",
      url: `/api/biblioteca/${creado.idRiesgoTipo}`,
      headers: await cabecerasCalidad(),
    });
    expect(resDelOk.statusCode).toBe(200);
    expect(resDelOk.json()).toEqual({
      eliminado: true,
      idRiesgoTipo: creado.idRiesgoTipo,
      codigo: "R-PR-31",
    });

    // 7. Unauthorized Técnico denied on project & Biblioteca endpoints.
    const resAjeno = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos/5/aceptacion",
      headers: await cabecerasTecnicoAjeno(),
      payload: { justificacion: "Intento ajeno", fecha: "2026-12-29" },
    });
    expect(resAjeno.statusCode).toBe(403);
  });
});
