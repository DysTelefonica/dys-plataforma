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
});

const cabecerasTecnicoAutorizado = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: String(REPARTO_PROPIO.tecnico1.id), nombre: REPARTO_PROPIO.tecnico1.nombre },
  ),
});

const cabecerasTecnicoSinProyecto = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: "999", nombre: "Persona Prueba99" },
  ),
});

describe("datos del proyecto y control de cambios global (BD)", () => {
  it("devuelve datos generales, responsables, riesgos de oferta y suministradores para Calidad y 403 para Técnico", async () => {
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosaintegrar
        (idriesgoext, codriesgo, idriesgo, origen, idedicion, descripcion, causaraiz, fechadetectado, motivonointegrado, trasladar, codriesgobiblioteca)
      VALUES
        (1, 'OF-01', 3, 'Oferta', 2, 'Riesgo de oferta trasladado al plan.', 'Causa raíz de oferta.', '2026-10-01 00:00:00', null, 'Sí', 'BIB-001'),
        (2, 'OF-02', null, 'Oferta', 2, 'Riesgo de oferta no integrado.', 'Dependencia resuelta.', '2026-10-05 00:00:00', 'Asumido antes del inicio del contrato.', 'No', null)
    `.execute(bd.db);

    const resCalidad = await app.inject({
      url: "/api/gestiones/1/proyecto",
      headers: await cabecerasCalidad(),
    });
    expect(resCalidad.statusCode).toBe(200);
    const datos = resCalidad.json();
    expect(datos.datosGenerales).toMatchObject({
      idProyecto: 1,
      idExpediente: 1,
      codExp: "EXP-PRUEBA-01",
    });
    expect(datos.responsables.length).toBeGreaterThanOrEqual(1);
    expect(datos.riesgosOferta).toHaveLength(2);
    expect(datos.riesgosOferta[0]).toMatchObject({
      codRiesgo: "OF-01",
      idRiesgoTrasladado: 3,
      codigoRiesgoTrasladado: "R001",
    });
    expect(datos.suministradores.length).toBeGreaterThanOrEqual(1);
    expect(datos.suministradores[0]?.nombre).toBe("Empresa Prueba A");

    const resTecnico = await app.inject({
      url: "/api/gestiones/1/proyecto",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resTecnico.statusCode).toBe(403);

    const resTecnicoInexistente = await app.inject({
      url: "/api/gestiones/99999/proyecto",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resTecnicoInexistente.statusCode).toBe(403);

    const resCalidad404 = await app.inject({
      url: "/api/gestiones/99999/proyecto",
      headers: await cabecerasCalidad(),
    });
    expect(resCalidad404.statusCode).toBe(404);
  });

  it("sin jurídica guardada propone la del expediente, unida con «|»", async () => {
    await sql`UPDATE gestion_riesgos_legacy.tbproyectos SET juridica = NULL WHERE idproyecto = 1`.execute(
      bd.db,
    );
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientessuministradores
        (idexpedientesuministrador, idexpediente, idsuministrador, contratistaprincipal)
      VALUES (101, 1, 1, 'Sí'), (102, 1, 2, 'Sí')
    `.execute(bd.db);
    const res = await app.inject({
      url: "/api/gestiones/1/proyecto",
      headers: await cabecerasCalidad(),
    });
    expect(res.json().datosGenerales.juridica).toBe("PRUEBA-A|PRUEBA-B");
  });

  it("muestra el cliente guardado, o el del expediente si no consta, y siempre los RAC del expediente", async () => {
    const ver = async () =>
      (
        await app.inject({ url: "/api/gestiones/1/proyecto", headers: await cabecerasCalidad() })
      ).json().datosGenerales;
    const correos = "prueba-rac1@empresa.test;prueba-rac2@empresa.test";
    await sql`UPDATE gestion_riesgos_legacy.tbproyectos SET cliente = 'Cliente Prueba', correorac = 'prueba-antiguo@empresa.test'`.execute(
      bd.db,
    );
    expect(await ver()).toMatchObject({ cliente: "Cliente Prueba", correoRac: correos });
    await sql`UPDATE gestion_riesgos_legacy.tbproyectos SET cliente = NULL, correorac = NULL`.execute(
      bd.db,
    );
    expect(await ver()).toMatchObject({ cliente: "Organismo Prueba", correoRac: correos });
    await sql`DELETE FROM expedientes_legacy.tbexpedientesracs`.execute(bd.db);
    await sql`UPDATE gestion_riesgos_legacy.tbproyectos SET correorac = 'prueba-antiguo@empresa.test'`.execute(
      bd.db,
    );
    expect(await ver()).toMatchObject({ correoRac: null });
  });

  it.each([
    ["05/07/2026", "2026-07-05"],
    ["2026-07-05", "2026-07-05"],
    ["pendiente", null],
  ])(
    "la fecha de firma guardada «%s» se lee igual en los datos y en el árbol",
    async (guardada, leida) => {
      await sql`UPDATE gestion_riesgos_legacy.tbproyectos SET fechafirmacontrato = ${guardada}`.execute(
        bd.db,
      );
      const headers = await cabecerasCalidad();
      const datos = await app.inject({ url: "/api/gestiones/1/proyecto", headers });
      expect(datos.statusCode).toBe(200);
      expect(datos.json().datosGenerales.fechaFirmaContrato).toBe(leida);
      const arbol = await app.inject({ url: "/api/gestiones/1/arbol", headers });
      expect(arbol.statusCode).toBe(200);
      expect(arbol.json().proyecto.fechaFirmaContrato).toBe(leida);
    },
  );

  it("muestra una gestión que no tiene expediente", async () => {
    await sql`UPDATE gestion_riesgos_legacy.tbproyectos SET idexpediente = NULL, juridica = NULL, correorac = 'prueba-antiguo@empresa.test' WHERE idproyecto = 1`.execute(
      bd.db,
    );
    const res = await app.inject({
      url: "/api/gestiones/1/proyecto",
      headers: await cabecerasCalidad(),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().datosGenerales).toMatchObject({
      idExpediente: null,
      juridica: null,
      correoRac: "prueba-antiguo@empresa.test",
    });
  });

  it("consulta /api/cambios con filtro de texto y acotado por autorización para Técnico", async () => {
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbcambios
        (idcambio, idproyecto, edicioninicial, edicionfinal, riesgo, nombrecampo, descripcion, fecharegistro)
      VALUES
        (1, 1, 2, 3, 'R001', 'valoracion', 'Incremento de valoración tras hito de proveedor.', '2026-12-20 09:30:00'),
        (2, 1, 2, 3, 'R003', 'mitigacion', 'Nueva acción de seguimiento en integración.', '2026-12-21 11:00:00')
    `.execute(bd.db);

    const resCalidad = await app.inject({
      url: "/api/cambios",
      headers: await cabecerasCalidad(),
    });
    expect(resCalidad.statusCode).toBe(200);
    expect(resCalidad.json().total).toBe(2);
    expect(resCalidad.json().elementos[0]?.riesgo).toBe("R003");

    const resFiltrado = await app.inject({
      url: "/api/cambios?q=valoracion",
      headers: await cabecerasCalidad(),
    });
    expect(resFiltrado.statusCode).toBe(200);
    expect(resFiltrado.json().total).toBe(1);
    expect(resFiltrado.json().elementos[0]?.riesgo).toBe("R001");

    const resTecnicoAutorizado = await app.inject({
      url: "/api/cambios",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resTecnicoAutorizado.statusCode).toBe(200);
    expect(resTecnicoAutorizado.json().total).toBe(2);

    const resTecnicoSinProyecto = await app.inject({
      url: "/api/cambios",
      headers: await cabecerasTecnicoSinProyecto(),
    });
    expect(resTecnicoSinProyecto.statusCode).toBe(200);
    expect(resTecnicoSinProyecto.json().total).toBe(0);
  });
});
