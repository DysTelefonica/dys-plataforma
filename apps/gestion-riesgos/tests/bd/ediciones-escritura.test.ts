import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { REPARTO_PROPIO } from "../../src/server/seed-personas.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { conectarConRolRestringido } from "./permisos-rol.js";
import { type BdTemporal, bloqueando, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let restringida: Awaited<ReturnType<typeof conectarConRolRestringido>>;

beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-29", REPARTO_PROPIO);
  claves = await crearClaves();
  restringida = await conectarConRolRestringido(bd);
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: restringida.db,
  });
});

afterEach(async () => {
  await app.close();
  await restringida.retirarRol();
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

const FIRMAS = {
  elaborado: REPARTO_PROPIO.tecnico1.nombre,
  revisado: REPARTO_PROPIO.calidad1.nombre,
  aprobado: REPARTO_PROPIO.calidad2.nombre,
};
/** Only a Técnico may mark the last publication; the rest is done as Calidad. */
const cabecerasTecnicoOCalidad = (ruta: string) =>
  ruta.endsWith("ultima-publicacion") ? cabecerasTecnicoAutorizado() : cabecerasCalidad();

describe("Fase 2B (CAP-6): metadatos de edición, E04-7, GR-062 y GR-063 (BD)", () => {
  it("actualiza metadatos de la edición activa y valida firmas y autorización", async () => {
    // Rejects Elaborado === Revisado.
    const resIgual = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2",
      headers: await cabecerasCalidad(),
      payload: {
        elaborado: REPARTO_PROPIO.tecnico1.nombre,
        revisado: REPARTO_PROPIO.tecnico1.nombre,
        aprobado: REPARTO_PROPIO.calidad1.nombre,
      },
    });
    expect(resIgual.statusCode).toBe(400);

    // Rejects unauthorized Técnico.
    const resAjeno = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2",
      headers: await cabecerasTecnicoAjeno(),
      payload: {
        elaborado: REPARTO_PROPIO.tecnico1.nombre,
        revisado: REPARTO_PROPIO.calidad1.nombre,
        aprobado: REPARTO_PROPIO.calidad2.nombre,
      },
    });
    expect(resAjeno.statusCode).toBe(403);

    // Rejects published edition (idEdicion = 1).
    const resPub = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/1",
      headers: await cabecerasCalidad(),
      payload: {
        elaborado: REPARTO_PROPIO.tecnico1.nombre,
        revisado: REPARTO_PROPIO.calidad1.nombre,
        aprobado: REPARTO_PROPIO.calidad2.nombre,
      },
    });
    expect(resPub.statusCode).toBe(409);

    // Calidad updates active edition 3 (idEdicion = 2).
    const resOk = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2",
      headers: await cabecerasCalidad(),
      payload: {
        elaborado: REPARTO_PROPIO.tecnico2.nombre,
        revisado: REPARTO_PROPIO.calidad1.nombre,
        aprobado: REPARTO_PROPIO.calidad2.nombre,
        entregadoACliente: true,
        comentarios: "Edición revisada por Calidad.",
        fechaMaxProximaPublicacion: "2027-04-15",
      },
    });
    expect(resOk.statusCode).toBe(200);
    expect(resOk.json()).toMatchObject({
      idEdicion: 2,
      elaborado: REPARTO_PROPIO.tecnico2.nombre,
      aprobado: REPARTO_PROPIO.calidad2.nombre,
      entregadoACliente: true,
      comentarios: "Edición revisada por Calidad.",
      fechaMaxProximaPublicacion: "2027-04-15",
    });

    // Authorized Técnico can also update edition comments.
    const resTecOk = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {
        elaborado: REPARTO_PROPIO.tecnico1.nombre,
        revisado: REPARTO_PROPIO.calidad1.nombre,
        aprobado: REPARTO_PROPIO.calidad2.nombre,
        comentarios: "Comentario actualizado por el técnico.",
      },
    });
    expect(resTecOk.statusCode).toBe(200);
    expect(resTecOk.json().comentarios).toBe("Comentario actualizado por el técnico.");
  });

  it("aplica regla E04-7 (4608419) en propuestaesultimaedicion: solo Técnico autorizado, activa y sin propuesta [GR-060/marcar-ultima-publicacion]", async () => {
    // Calidad gets 403.
    const resCal = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2/ultima-publicacion",
      headers: await cabecerasCalidad(),
      payload: { propuestaEsUltimaEdicion: true },
    });
    expect(resCal.statusCode).toBe(403);

    // Unauthorized Técnico gets 403.
    const resAjeno = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2/ultima-publicacion",
      headers: await cabecerasTecnicoAjeno(),
      payload: { propuestaEsUltimaEdicion: true },
    });
    expect(resAjeno.statusCode).toBe(403);

    // Published edition gets 409.
    const resPub = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/1/ultima-publicacion",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { propuestaEsUltimaEdicion: true },
    });
    expect(resPub.statusCode).toBe(409);

    // Authorized Técnico marks active edition 3 (idEdicion = 2) as closing (-1).
    const resSi = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2/ultima-publicacion",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { propuestaEsUltimaEdicion: true },
    });
    expect(resSi.statusCode).toBe(200);
    expect(resSi.json().propuestaEsUltimaEdicion).toBe(true);

    const filaSi = await sql<{ propuestaesultimaedicion: number }>`
      SELECT propuestaesultimaedicion FROM gestion_riesgos_legacy.tbproyectosediciones WHERE idedicion = 2
    `.execute(bd.db);
    expect(filaSi.rows[0]?.propuestaesultimaedicion).toBe(-1);

    // Proposed edition blocks toggling with 409.
    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET fechapreparadaparapublicar = '2026-12-29'
      WHERE idedicion = 2
    `.execute(bd.db);

    const resPropuesta = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2/ultima-publicacion",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { propuestaEsUltimaEdicion: false },
    });
    expect(resPropuesta.statusCode).toBe(409);

    // Clear proposal -> Técnico toggles back to 0.
    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET fechapreparadaparapublicar = NULL
      WHERE idedicion = 2
    `.execute(bd.db);

    const resNo = await app.inject({
      method: "PATCH",
      url: "/api/gestiones/1/ediciones/2/ultima-publicacion",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { propuestaEsUltimaEdicion: false },
    });
    expect(resNo.statusCode).toBe(200);
    const filaNo = await sql<{ propuestaesultimaedicion: number }>`
      SELECT propuestaesultimaedicion FROM gestion_riesgos_legacy.tbproyectosediciones WHERE idedicion = 2
    `.execute(bd.db);
    expect(filaNo.rows[0]?.propuestaesultimaedicion).toBe(0);
  });

  it.each([
    ["editar la edición", "PATCH", "/2", FIRMAS],
    ["marcar la última", "PATCH", "/2/ultima-publicacion", { propuestaEsUltimaEdicion: true }],
    ["eliminar la edición", "DELETE", "/2", undefined],
  ] as const)(
    "%s espera su turno: 409 sin cambios si otra sesión publica mientras tanto",
    async (_caso, method, ruta, payload) => {
      const headers = await cabecerasTecnicoOCalidad(ruta);
      const [res] = await bloqueando(
        bd,
        (trx) =>
          sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET fechapublicacion = '2026-12-29' WHERE idedicion = 2`.execute(
            trx,
          ),
        () => [app.inject({ method, url: `/api/gestiones/1/ediciones${ruta}`, headers, payload })],
      );
      expect(res?.statusCode).toBe(409);
      const { rows } = await sql<{ publicada: boolean }>`
      SELECT fechapublicacion IS NOT NULL AS publicada
      FROM gestion_riesgos_legacy.tbproyectosediciones WHERE idedicion = 2
    `.execute(bd.db);
      expect(rows).toEqual([{ publicada: true }]);
    },
  );

  it("GR-062: reabre la última edición publicada, restaura fechafinreal, elimina reversas y NO toca agedo20_legacy [GR-062/reabrir-la-edicion]", async () => {
    // Prepare agedo20_legacy document + closed published edition 3 (idEdicion = 2) + PM/PC actions & reverse rows.
    await sql`
      INSERT INTO agedo20_legacy.tbdocumentos (iddocumento, codigo, titulo)
      VALUES (777, 'DOC-PRUEBA-777', 'Informe sintético de prueba')
    `.execute(bd.db);

    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET fechapublicacion = '2026-12-28',
          iddocumentoagedo = 777,
          nombrearchivoinforme = 'informe-ed3.pdf',
          propuestaesultimaedicion = -1
      WHERE idedicion = 2
    `.execute(bd.db);

    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectos
      SET fechacierre = '2026-12-28'
      WHERE idproyecto = 1
    `.execute(bd.db);

    // Seed PM and PC action closing dates + reverse rows (one restoring NULL, one restoring an earlier date).
    const pmAcciones = await sql<{ idaccionmitigacion: number }>`
      SELECT d.idaccionmitigacion
      FROM gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle d
      JOIN gestion_riesgos_legacy.tbriesgosplanmitigacionppal p ON p.idmitigacion = d.idmitigacion
      JOIN gestion_riesgos_legacy.tbriesgos r ON r.idriesgo = p.idriesgo
      WHERE r.idedicion = 2
      ORDER BY d.idaccionmitigacion ASC
    `.execute(bd.db);
    const idPmAccion = pmAcciones.rows[0]?.idaccionmitigacion;
    expect(idPmAccion).toBeDefined();

    const pcAcciones = await sql<{ idaccioncontingencia: number }>`
      SELECT d.idaccioncontingencia
      FROM gestion_riesgos_legacy.tbriesgosplancontingenciadetalle d
      JOIN gestion_riesgos_legacy.tbriesgosplancontingenciappal p ON p.idcontingencia = d.idcontingencia
      JOIN gestion_riesgos_legacy.tbriesgos r ON r.idriesgo = p.idriesgo
      WHERE r.idedicion = 2
      ORDER BY d.idaccioncontingencia ASC
    `.execute(bd.db);
    const idPcAccion = pcAcciones.rows[0]?.idaccioncontingencia;
    expect(idPcAccion).toBeDefined();

    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle
      SET fechafinreal = '2026-12-28'
      WHERE idaccionmitigacion = ${idPmAccion}
    `.execute(bd.db);
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa
        (idaccionmitigacion, idedicion, fechafinreal, estado)
      VALUES (${idPmAccion}, 2, NULL, 'Activa')
    `.execute(bd.db);

    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgosplancontingenciadetalle
      SET fechafinreal = '2026-12-28'
      WHERE idaccioncontingencia = ${idPcAccion}
    `.execute(bd.db);
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa
        (idaccioncontingencia, idedicion, fechafinreal, estado)
      VALUES (${idPcAccion}, 2, '2026-12-10', 'Finalizada')
    `.execute(bd.db);

    // Non-latest published edition (idEdicion = 1) must be rejected with 409.
    const resNoUltima = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/ediciones/1/reabrir",
      headers: await cabecerasCalidad(),
    });
    expect(resNoUltima.statusCode).toBe(409);

    // Técnico must be rejected with 403.
    const resTec = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/ediciones/2/reabrir",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resTec.statusCode).toBe(403);

    // Calidad reopens latest published edition 3 (idEdicion = 2).
    const resOk = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/ediciones/2/reabrir",
      headers: await cabecerasCalidad(),
    });
    expect(resOk.statusCode).toBe(200);
    expect(resOk.json()).toMatchObject({
      reabierta: true,
      idEdicion: 2,
      accionesPmRestauradas: 1,
      accionesPcRestauradas: 1,
      reversasPmEliminadas: 1,
      reversasPcEliminadas: 1,
      fechaCierreLimpiada: true,
    });

    // Verify edition publication columns cleared & project reopened.
    const edRow = await sql<{
      fechapublicacion: Date | null;
      iddocumentoagedo: number | null;
      nombrearchivoinforme: string | null;
    }>`
      SELECT fechapublicacion, iddocumentoagedo, nombrearchivoinforme
      FROM gestion_riesgos_legacy.tbproyectosediciones
      WHERE idedicion = 2
    `.execute(bd.db);
    expect(edRow.rows[0]?.fechapublicacion).toBeNull();
    expect(edRow.rows[0]?.iddocumentoagedo).toBeNull();
    expect(edRow.rows[0]?.nombrearchivoinforme).toBeNull();

    const projRow = await sql<{ fechacierre: Date | null }>`
      SELECT fechacierre FROM gestion_riesgos_legacy.tbproyectos WHERE idproyecto = 1
    `.execute(bd.db);
    expect(projRow.rows[0]?.fechacierre).toBeNull();

    // Verify PM/PC `fechafinreal` restored & reverse rows deleted.
    const pmRestored = await sql<{ fechafinreal: Date | null }>`
      SELECT fechafinreal FROM gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle
      WHERE idaccionmitigacion = ${idPmAccion}
    `.execute(bd.db);
    expect(pmRestored.rows[0]?.fechafinreal).toBeNull();

    const pcRestored = await sql<{ fechafinreal: string | null }>`
      SELECT to_char(fechafinreal, 'YYYY-MM-DD') AS fechafinreal
      FROM gestion_riesgos_legacy.tbriesgosplancontingenciadetalle
      WHERE idaccioncontingencia = ${idPcAccion}
    `.execute(bd.db);
    expect(pcRestored.rows[0]?.fechafinreal).toBe("2026-12-10");

    const revPmCount = await sql<{ n: string }>`
      SELECT count(*)::text AS n FROM gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa WHERE idedicion = 2
    `.execute(bd.db);
    const revPcCount = await sql<{ n: string }>`
      SELECT count(*)::text AS n FROM gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa WHERE idedicion = 2
    `.execute(bd.db);
    expect(Number(revPmCount.rows[0]?.n)).toBe(0);
    expect(Number(revPcCount.rows[0]?.n)).toBe(0);

    // External schema agedo20_legacy.tbdocumentos is strictly read-only and must remain intact.
    const agedoRow = await sql<{ iddocumento: number }>`
      SELECT iddocumento FROM agedo20_legacy.tbdocumentos WHERE iddocumento = 777
    `.execute(bd.db);
    expect(agedoRow.rows).toHaveLength(1);
  });

  it("dos reaperturas simultáneas: la segunda ve la edición ya abierta y responde 409", async () => {
    await sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET fechapublicacion = '2026-12-29' WHERE idedicion = 2`.execute(
      bd.db,
    );
    const headers = await cabecerasCalidad();
    const reabrir = () =>
      app.inject({ method: "POST", url: "/api/gestiones/1/ediciones/2/reabrir", headers });
    const respuestas = await bloqueando(
      bd,
      () => Promise.resolve(),
      () => [reabrir(), reabrir()],
    );
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  });

  it("GR-063: elimina la última edición sin publicar, limpia huérfanos y reactiva la edición anterior sin tocar agedo20_legacy [GR-063/eliminar-la-edicion-activa]", async () => {
    await sql`
      INSERT INTO agedo20_legacy.tbdocumentos (iddocumento, codigo, titulo)
      VALUES (888, 'DOC-PRUEBA-888', 'Informe edición anterior')
    `.execute(bd.db);
    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET iddocumentoagedo = 888, nombrearchivoinforme = 'informe-ed2.pdf'
      WHERE idedicion = 1
    `.execute(bd.db);
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbproyectoedicionescorreorevision (idedicion, usuariocalidad)
      VALUES (2, ${REPARTO_PROPIO.calidad1.nombre})
    `.execute(bd.db);

    // Cannot delete first/published edition (idEdicion = 1) -> 409.
    const resPrimera = await app.inject({
      method: "DELETE",
      url: "/api/gestiones/1/ediciones/1",
      headers: await cabecerasCalidad(),
    });
    expect(resPrimera.statusCode).toBe(409);

    // Técnico gets 403.
    const resTec = await app.inject({
      method: "DELETE",
      url: "/api/gestiones/1/ediciones/2",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resTec.statusCode).toBe(403);

    // Calidad deletes active edition 3 (idEdicion = 2).
    const resDel = await app.inject({
      method: "DELETE",
      url: "/api/gestiones/1/ediciones/2",
      headers: await cabecerasCalidad(),
    });
    expect(resDel.statusCode).toBe(200);
    expect(resDel.json()).toMatchObject({
      eliminada: true,
      idEdicionEliminada: 2,
      edicionEliminada: 3,
      idEdicionActivaSiguiente: 1,
      edicionActivaSiguiente: 2,
    });

    // Edition 2 deleted along with orphan anexos and correo revision rows.
    const edRestantes = await sql<{
      idedicion: number;
      fechapublicacion: Date | null;
      iddocumentoagedo: number | null;
    }>`
      SELECT idedicion, fechapublicacion, iddocumentoagedo
      FROM gestion_riesgos_legacy.tbproyectosediciones
      WHERE idproyecto = 1
    `.execute(bd.db);
    expect(edRestantes.rows).toHaveLength(1);
    expect(edRestantes.rows[0]?.idedicion).toBe(1);
    expect(edRestantes.rows[0]?.fechapublicacion).toBeNull();
    expect(edRestantes.rows[0]?.iddocumentoagedo).toBeNull();

    const anexosEd2 = await sql<{ n: string }>`
      SELECT count(*)::text AS n FROM gestion_riesgos_legacy.tbanexos WHERE idedicion = 2
    `.execute(bd.db);
    const correosEd2 = await sql<{ n: string }>`
      SELECT count(*)::text AS n FROM gestion_riesgos_legacy.tbproyectoedicionescorreorevision WHERE idedicion = 2
    `.execute(bd.db);
    expect(Number(anexosEd2.rows[0]?.n)).toBe(0);
    expect(Number(correosEd2.rows[0]?.n)).toBe(0);

    // agedo20_legacy.tbdocumentos untouched!
    const agedoRow = await sql<{ iddocumento: number }>`
      SELECT iddocumento FROM agedo20_legacy.tbdocumentos WHERE iddocumento = 888
    `.execute(bd.db);
    expect(agedoRow.rows).toHaveLength(1);

    // Now attempting to delete the remaining (first) edition must fail with 409.
    const resUnica = await app.inject({
      method: "DELETE",
      url: "/api/gestiones/1/ediciones/1",
      headers: await cabecerasCalidad(),
    });
    expect(resUnica.statusCode).toBe(409);
  });
});
