import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adaptadorAnexosFs } from "@dys/almacen-ficheros";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { fechaIso } from "../../src/server/publicabilidad.js";
import {
  MENSAJE_EDICION_NO_PUBLICABLE,
  MENSAJE_MARCA_ULTIMA_CAMBIADA,
} from "../../src/server/publicacion-publicar-logica.js";
import { sumarMesesIso } from "../../src/server/riesgos-logica.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { REPARTO_PROPIO } from "../../src/server/seed-personas.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const HOY_SEMILLA = "2026-12-30";

/** Publicación esperada como éxito; si falla, muestra el cuerpo de la respuesta en el error. */
function esperarPublicada(res: { statusCode: number; body: string }): void {
  if (res.statusCode !== 200) {
    throw new Error(`Publicación falló con ${res.statusCode}: ${res.body}`);
  }
}

let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let app: FastifyInstance;
let raizTmp: string;

beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, HOY_SEMILLA, REPARTO_PROPIO);
  raizTmp = await mkdtemp(join(tmpdir(), "gr-fase5b-publicar-"));

  claves = await crearClaves();
  db = createDb<Database>(bd.url, logger);
  app = await buildApp(
    loadConfig({
      LANZADERA_JWKS: JSON.stringify(claves.jwks),
      ANEXOS_FS_RAIZ: raizTmp,
    }),
    {
      logger,
      db,
      almacenAnexos: adaptadorAnexosFs(raizTmp),
    },
  );
});

afterEach(async () => {
  await app.close();
  await bd.cerrar();
  await rm(raizTmp, { recursive: true, force: true });
});

const cabecerasCalidad = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioCalidad: true },
    { sub: String(REPARTO_PROPIO.calidad1.id), nombre: REPARTO_PROPIO.calidad1.nombre },
  ),
  "sec-fetch-site": "same-origin",
});

const hoyIsoReal = () => fechaIso(new Date()) ?? new Date().toISOString().slice(0, 10);

async function prepararEvidenciaSuministrador(idEdicion: number): Promise<void> {
  const fila = await db
    .selectFrom("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
    .select("id")
    .where("idedicion", "=", idEdicion)
    .executeTakeFirstOrThrow();
  await sql`
    UPDATE gestion_riesgos_legacy.tbproyectosedicionessuministradores
    SET idanexo = 900
    WHERE id = ${fila.id}
  `.execute(bd.db);
}

async function prepararModoCierre(): Promise<void> {
  await sql`
    UPDATE gestion_riesgos_legacy.tbproyectosediciones
    SET propuestaesultimaedicion = -1, fechapreparadaparapublicar = '2026-12-29'
    WHERE idedicion = 2
  `.execute(bd.db);
  await prepararEvidenciaSuministrador(2);
}

async function prepararModoNormal(): Promise<void> {
  await sql`
    UPDATE gestion_riesgos_legacy.tbproyectosediciones
    SET propuestaesultimaedicion = 0, fechapreparadaparapublicar = '2026-12-29'
    WHERE idedicion = 2
  `.execute(bd.db);
  await prepararEvidenciaSuministrador(2);
  // Complete the contingency plan required by R004 in non-closing mode (identity provides the ids).
  const planPc = await sql<{ idcontingencia: number }>`
    INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciappal
      (idriesgo, codcontingencia, disparadordelplan, estado)
    VALUES (5, 'PC-02', 'Desviación en la cobertura de pruebas integradas.', 'Definido')
    RETURNING idcontingencia
  `.execute(bd.db);
  const idPlanPc = planPc.rows[0]?.idcontingencia;
  if (typeof idPlanPc !== "number")
    throw new Error("No se ha creado el plan de contingencia de prueba");
  await sql`
    INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciadetalle
      (idcontingencia, codaccion, accion, responsableaccion, fechafinprevista, estado)
    VALUES (${idPlanPc}, 'AC-03', 'Activar entorno de pruebas alternativo.', 'Persona Prueba01', '2027-01-15', 'Planificada')
  `.execute(bd.db);
  await sql`
    INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, consorciopropio)
    VALUES (10, 'Consorcio Propio Prueba', 'B00000010', 'Sí')
  `.execute(bd.db);
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpedientesuministrador, idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
    VALUES
      (10, 1, 10, NULL, 'Sí', 'No'),
      (11, 1, 2, 10, 'No', 'Sí')
  `.execute(bd.db);
}

describe("Fase 5B: publicar edición (BD)", () => {
  it("publica en modo cierre: reversas, cierre de acciones y riesgos, informe, cierre de proyecto y log", async () => {
    await prepararModoCierre();
    // Sentinel reverse row for an action no longer in the edition: must remain untouched.
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa
        (idaccionmitigacion, idedicion, fechainicio, fechafinprevista, fechafinreal)
      VALUES (999, 1, NULL, NULL, NULL)
    `.execute(bd.db);
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgos
      SET coloricono = 'rojo', nombreicono = 'aviso'
      WHERE idriesgo = 3
    `.execute(bd.db);
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgosplanmitigacionppal SET nombreicono = 'aviso'
      WHERE idriesgo IN (SELECT idriesgo FROM gestion_riesgos_legacy.tbriesgos WHERE idedicion = 2)
    `.execute(bd.db);
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle SET nombreicono = 'aviso'
      WHERE idmitigacion IN (
        SELECT idmitigacion FROM gestion_riesgos_legacy.tbriesgosplanmitigacionppal
        WHERE idriesgo IN (SELECT idriesgo FROM gestion_riesgos_legacy.tbriesgos WHERE idedicion = 2)
      )
    `.execute(bd.db);
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgosplancontingenciappal SET nombreicono = 'aviso'
      WHERE idriesgo IN (SELECT idriesgo FROM gestion_riesgos_legacy.tbriesgos WHERE idedicion = 2)
    `.execute(bd.db);
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgosplancontingenciadetalle SET nombreicono = 'aviso'
      WHERE idcontingencia IN (
        SELECT idcontingencia FROM gestion_riesgos_legacy.tbriesgosplancontingenciappal
        WHERE idriesgo IN (SELECT idriesgo FROM gestion_riesgos_legacy.tbriesgos WHERE idedicion = 2)
      )
    `.execute(bd.db);

    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/publicar",
      headers: await cabecerasCalidad(),
      payload: { propuestaEsUltimaEdicion: true },
    });
    esperarPublicada(res);
    const hoy = hoyIsoReal();
    expect(res.json()).toMatchObject({
      idEdicion: 2,
      edicion: 3,
      fechaPublicacion: hoy,
      esUltimaEdicion: true,
      cerradoProyecto: true,
      nombreArchivoInforme: "GR-EXP-PRUEBA-01-3.html",
      nuevaEdicion: null,
    });

    const almacen = adaptadorAnexosFs(raizTmp);
    expect(await almacen.existe("GR-EXP-PRUEBA-01-3.html")).toBe(true);

    const reversasPm = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa")
      .selectAll()
      .orderBy("idaccionmitigacion", "asc")
      .execute();
    expect(reversasPm.map((r) => r.idaccionmitigacion)).toEqual([1, 2, 3, 999]);
    const reversa1 = reversasPm.find((r) => r.idaccionmitigacion === 1);
    expect(reversa1?.idedicion).toBe(2);
    expect(fechaIso(reversa1?.fechainicio)).toBe("2026-11-30");
    const reversasPc = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa")
      .selectAll()
      .orderBy("idaccioncontingencia", "asc")
      .execute();
    expect(reversasPc.map((r) => r.idaccioncontingencia)).toEqual([1, 2]);

    const accionesPm = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
      .select(["idaccionmitigacion", "fechafinprevista", "fechafinreal"])
      .orderBy("idaccionmitigacion", "asc")
      .execute();
    expect(fechaIso(accionesPm.find((a) => a.idaccionmitigacion === 1)?.fechafinreal)).toBe(
      "2026-12-18",
    );
    expect(fechaIso(accionesPm.find((a) => a.idaccionmitigacion === 2)?.fechafinreal)).toBe(hoy);
    expect(fechaIso(accionesPm.find((a) => a.idaccionmitigacion === 3)?.fechafinreal)).toBe(hoy);

    const riesgos = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select([
        "idriesgo",
        "estado",
        "fechaestado",
        "hayerrorenriesgo",
        "coloricono",
        "nombreicono",
      ])
      .where("idedicion", "=", 2)
      .orderBy("idriesgo", "asc")
      .execute();
    for (const riesgo of riesgos) {
      expect(riesgo.hayerrorenriesgo).toBeNull();
      expect(riesgo.coloricono).toBeNull();
    }
    expect(riesgos.find((r) => r.idriesgo === 3)?.nombreicono).toBe("aviso");
    for (const tabla of [
      "tbriesgosplanmitigacionppal",
      "tbriesgosplanmitigaciondetalle",
      "tbriesgosplancontingenciappal",
      "tbriesgosplancontingenciadetalle",
    ] as const) {
      const filas = await db
        .selectFrom(
          `gestion_riesgos_legacy.${tabla}` as "gestion_riesgos_legacy.tbriesgosplanmitigacionppal",
        )
        .select("nombreicono")
        .execute();
      expect(filas.every((f) => f.nombreicono === null)).toBe(true);
    }
    expect(riesgos.find((r) => r.idriesgo === 3)?.estado).toBe("Cerrado");
    expect(riesgos.find((r) => r.idriesgo === 4)?.estado).toBe("Aceptado");
    expect(riesgos.find((r) => r.idriesgo === 5)?.estado).toBe("Cerrado");
    expect(riesgos.find((r) => r.idriesgo === 3)?.fechaestado).toBe(hoy);

    const edicion = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .selectAll()
      .where("idedicion", "=", 2)
      .executeTakeFirstOrThrow();
    expect(fechaIso(edicion.fechapublicacion)).toBe(hoy);
    expect(edicion.nombrearchivoinforme).toBe("GR-EXP-PRUEBA-01-3.html");
    expect(edicion.iddocumentoagedo).toBeNull();
    expect(fechaIso(edicion.fechamaxproximapublicacion)).toBe(sumarMesesIso(hoy, 3));
    expect(edicion.elaborado).toBe(REPARTO_PROPIO.tecnico1.nombre);
    expect(edicion.revisado).toBe(REPARTO_PROPIO.calidad1.nombre);

    const proyecto = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .select(["fechacierre", "fechamaxproximapublicacion"])
      .where("idproyecto", "=", 1)
      .executeTakeFirstOrThrow();
    expect(fechaIso(proyecto.fechacierre)).toBe(hoy);

    const log = await db
      .selectFrom("gestion_riesgos_legacy.tblogpublicaciones")
      .selectAll()
      .where("idedicion", "=", 2)
      .where("fechapublicacion", "is not", null)
      .execute();
    expect(log).toHaveLength(1);
    expect(log[0]?.usuariofechapublicacion).toBe(REPARTO_PROPIO.calidad1.nombre);
    expect(fechaIso(log[0]?.fechapublicacion)).toBe(hoy);

    const ediciones = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select("idedicion")
      .where("idproyecto", "=", 1)
      .execute();
    expect(ediciones).toHaveLength(2);
  });

  it("publica en modo normal creando la edición siguiente copiada con planes, acciones y suministradores", async () => {
    await prepararModoNormal();
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa
        (idaccionmitigacion, idedicion, fechainicio, fechafinprevista, fechafinreal)
      VALUES (999, 1, NULL, NULL, NULL)
    `.execute(bd.db);

    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/publicar",
      headers: await cabecerasCalidad(),
      payload: { propuestaEsUltimaEdicion: false },
    });
    esperarPublicada(res);
    const hoy = hoyIsoReal();
    const cuerpo = res.json();
    expect(cuerpo).toMatchObject({
      idEdicion: 2,
      edicion: 3,
      fechaPublicacion: hoy,
      esUltimaEdicion: false,
      cerradoProyecto: false,
      nombreArchivoInforme: "GR-EXP-PRUEBA-01-3.html",
    });
    expect(cuerpo.nuevaEdicion).toMatchObject({ edicion: 4 });

    // Non-closing publication does not touch reverse rows or action closing dates.
    const reversas = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa")
      .select("idaccionmitigacion")
      .execute();
    expect(reversas.map((r) => r.idaccionmitigacion)).toEqual([999]);
    const accion2 = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")
      .select("fechafinreal")
      .where("idaccionmitigacion", "=", 2)
      .executeTakeFirstOrThrow();
    expect(accion2.fechafinreal).toBeNull();
    const riesgoPublicado = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["estado", "hayerrorenriesgo"])
      .where("idriesgo", "=", 3)
      .executeTakeFirstOrThrow();
    expect(riesgoPublicado.estado).toBe("Abierto");

    const proyecto = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectos")
      .select(["fechacierre", "fechamaxproximapublicacion"])
      .where("idproyecto", "=", 1)
      .executeTakeFirstOrThrow();
    expect(proyecto.fechacierre).toBeNull();
    expect(fechaIso(proyecto.fechamaxproximapublicacion)).toBe(sumarMesesIso(hoy, 3));

    const nuevaEdicion = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .selectAll()
      .where("edicion", "=", 4)
      .where("idproyecto", "=", 1)
      .executeTakeFirstOrThrow();
    expect(nuevaEdicion.propuestaesultimaedicion).toBe(0);
    expect(fechaIso(nuevaEdicion.fechaedicion)).toBe(hoy);
    expect(fechaIso(nuevaEdicion.fechapublicacion)).toBeNull();
    expect(nuevaEdicion.elaborado).toBe(REPARTO_PROPIO.tecnico1.nombre);
    expect(nuevaEdicion.revisado).toBe(REPARTO_PROPIO.calidad1.nombre);
    expect(nuevaEdicion.aprobado).toBe(REPARTO_PROPIO.calidad1.nombre);
    expect(nuevaEdicion.permitidoimprimirexcel).toBe("Sí");
    expect(fechaIso(nuevaEdicion.fechamaxproximapublicacion)).toBe(sumarMesesIso(hoy, 3));

    const riesgosNuevos = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idriesgo", "codigoriesgo", "priorizacion", "estado"])
      .where("idedicion", "=", nuevaEdicion.idedicion)
      .orderBy("codigoriesgo", "asc")
      .execute();
    expect(riesgosNuevos.map((r) => r.codigoriesgo)).toEqual(["R001", "R003", "R004"]);
    expect(riesgosNuevos.find((r) => r.codigoriesgo === "R001")?.priorizacion).toBe(1);

    const planesPmNuevos = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal as p")
      .innerJoin("gestion_riesgos_legacy.tbriesgos as r", "r.idriesgo", "p.idriesgo")
      .select(["p.idmitigacion"])
      .where("r.idedicion", "=", nuevaEdicion.idedicion)
      .execute();
    expect(planesPmNuevos).toHaveLength(2);
    const planesPcNuevos = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplancontingenciappal as p")
      .innerJoin("gestion_riesgos_legacy.tbriesgos as r", "r.idriesgo", "p.idriesgo")
      .select(["p.idcontingencia"])
      .where("r.idedicion", "=", nuevaEdicion.idedicion)
      .execute();
    expect(planesPcNuevos).toHaveLength(2);

    const suministradoresNuevos = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectosedicionessuministradores")
      .select("idsuministrador")
      .where("idedicion", "=", nuevaEdicion.idedicion)
      .execute();
    expect(suministradoresNuevos.map((s) => s.idsuministrador)).toEqual([2]);

    const log = await db
      .selectFrom("gestion_riesgos_legacy.tblogpublicaciones")
      .select("idedicion")
      .where("fechapublicacion", "is not", null)
      .execute();
    expect(log).toHaveLength(1);
  });

  it("rechaza la publicación si la marca de última edición cambió y no escribe nada", async () => {
    await prepararModoCierre();
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/publicar",
      headers: await cabecerasCalidad(),
      payload: { propuestaEsUltimaEdicion: false },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe(MENSAJE_MARCA_ULTIMA_CAMBIADA);

    const edicion = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select(["fechapublicacion", "nombrearchivoinforme"])
      .where("idedicion", "=", 2)
      .executeTakeFirstOrThrow();
    expect(edicion.fechapublicacion).toBeNull();
    expect(edicion.nombrearchivoinforme).toBeNull();
    const reversas = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa")
      .select("idaccionmitigacion")
      .execute();
    expect(reversas).toEqual([]);
    const log = await db
      .selectFrom("gestion_riesgos_legacy.tblogpublicaciones")
      .select("id")
      .execute();
    expect(log).toEqual([]);
    const almacen = adaptadorAnexosFs(raizTmp);
    expect(await almacen.existe("GR-EXP-PRUEBA-01-3.html")).toBe(false);
  });

  it("rechaza una edición no publicable con el mensaje literal y no escribe nada", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/publicar",
      headers: await cabecerasCalidad(),
      payload: { propuestaEsUltimaEdicion: false },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe(MENSAJE_EDICION_NO_PUBLICABLE);
    expect(res.json().errores.length).toBeGreaterThan(0);
    const edicion = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select("fechapublicacion")
      .where("idedicion", "=", 2)
      .executeTakeFirstOrThrow();
    expect(edicion.fechapublicacion).toBeNull();
  });

  it("rechaza la publicación si faltan los firmantes del proyecto", async () => {
    await prepararModoCierre();
    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectos SET elaborado = '' WHERE idproyecto = 1
    `.execute(bd.db);
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/publicar",
      headers: await cabecerasCalidad(),
      payload: { propuestaEsUltimaEdicion: true },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("Falta Elaborado");
    const edicion = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select("fechapublicacion")
      .where("idedicion", "=", 2)
      .executeTakeFirstOrThrow();
    expect(edicion.fechapublicacion).toBeNull();
  });

  it("rechaza a Técnico con 403 antes de escribir", async () => {
    await prepararModoCierre();
    const pase = await firmarPase(
      claves,
      { EsUsuarioTecnico: true },
      { sub: String(REPARTO_PROPIO.tecnico1.id), nombre: REPARTO_PROPIO.tecnico1.nombre },
    );
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/publicar",
      headers: { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin" },
      payload: { propuestaEsUltimaEdicion: true },
    });
    expect(res.statusCode).toBe(403);
    const edicion = await db
      .selectFrom("gestion_riesgos_legacy.tbproyectosediciones")
      .select("fechapublicacion")
      .where("idedicion", "=", 2)
      .executeTakeFirstOrThrow();
    expect(edicion.fechapublicacion).toBeNull();
  });

  it("hereda la priorización de la edición anterior cuando el riesgo no tiene la suya (E04-6)", async () => {
    await prepararModoCierre();
    const riesgo = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idriesgo", "codigoriesgo"])
      .where("idedicion", "=", 2)
      .orderBy("idriesgo", "asc")
      .executeTakeFirstOrThrow();
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgos SET priorizacion = NULL
      WHERE idedicion IN (1, 2)
    `.execute(bd.db);
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgos SET priorizacion = 7
      WHERE idedicion = 1 AND codigoriesgo = ${riesgo.codigoriesgo}
    `.execute(bd.db);

    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/publicar",
      headers: await cabecerasCalidad(),
      payload: { propuestaEsUltimaEdicion: true },
    });
    esperarPublicada(res);
    const publicado = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["priorizacion"])
      .where("idriesgo", "=", riesgo.idriesgo)
      .executeTakeFirstOrThrow();
    expect(publicado.priorizacion).toBe(7);
    const otros = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .select(["idriesgo", "priorizacion"])
      .where("idedicion", "=", 2)
      .where("idriesgo", "!=", riesgo.idriesgo)
      .execute();
    expect(otros.every((r) => r.priorizacion === null)).toBe(true);
  });
});
