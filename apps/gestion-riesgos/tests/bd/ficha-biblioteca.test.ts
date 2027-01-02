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

describe("ficha completa, anexos, cambios y biblioteca (BD)", () => {
  it("lista la biblioteca de riesgos para Calidad con filtros y devuelve 403 a Técnico [GR-100/consultar-y-filtrar]", async () => {
    const resCalidad = await app.inject({
      url: "/api/biblioteca",
      headers: await cabecerasCalidad(),
    });
    expect(resCalidad.statusCode).toBe(200);
    const cuerpo = resCalidad.json();
    expect(cuerpo.total).toBe(3);
    expect(cuerpo.elementos.map((e: { codigo: string }) => e.codigo)).toEqual([
      "BIB-001",
      "BIB-002",
      "BIB-003",
    ]);

    const resFiltrado = await app.inject({
      url: "/api/biblioteca?q=BIB-002&familia=Alcance&soloActivos=true",
      headers: await cabecerasCalidad(),
    });
    expect(resFiltrado.statusCode).toBe(200);
    expect(resFiltrado.json().total).toBe(1);

    const resTec = await app.inject({
      url: "/api/biblioteca",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resTec.statusCode).toBe(403);
  });

  it("carga la ficha completa de /api/gestiones/1/riesgos/3 con planes, materializaciones, NCs e histórico [GR-070/consultar-la-ficha]", async () => {
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosmaterializaciones
        (id, idproyecto, codigoriesgo, fecha, idedicion, esmaterializacion, idnc, paranc, fechadecison, estado, idplancontingencia)
      VALUES
        (1, 1, 'R001', '2026-12-20 00:00:00', 2, 'Sí', 42, 'Sí', '2026-12-21 00:00:00', 'En seguimiento', 1)
    `.execute(bd.db);

    await sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosnc
        (id, idriesgo, idnc, fecharegistro, paranc, fechadecison)
      VALUES
        (1, 3, 42, '2026-12-21 00:00:00', 'Sí', '2026-12-22 00:00:00')
    `.execute(bd.db);

    const res = await app.inject({
      url: "/api/gestiones/1/riesgos/3",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(res.statusCode).toBe(200);
    const ficha = res.json();
    expect(ficha.riesgo).toMatchObject({
      idRiesgo: 3,
      codigo: "R001",
      codigoBiblioteca: "BIB-001",
    });
    expect(ficha.planes).toHaveLength(2);
    expect(ficha.historico).toHaveLength(2);
    expect(ficha.materializaciones).toHaveLength(1);
    expect(ficha.materializaciones[0]).toMatchObject({
      idNc: 42,
      fechaDecision: "2026-12-21",
    });
    expect(ficha.ncsVinculadas).toHaveLength(1);
    expect(ficha.ncsVinculadas[0]).toMatchObject({
      idNc: 42,
      fechaDecision: "2026-12-22",
    });

    const res403 = await app.inject({
      url: "/api/gestiones/1/riesgos/3",
      headers: await cabecerasTecnicoSinProyecto(),
    });
    expect(res403.statusCode).toBe(403);
  });

  it("consulta /api/gestiones/1/anexos y /api/gestiones/1/cambios respetando autorización [GR-093/listar-los-anexos]", async () => {
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbanexos
        (idanexo, idproyecto, idedicion, idriesgo, fechaanexo, titulo, nombrearchivo, evidenciaute, evidenciasuministrador)
      VALUES
        (1, 1, 2, null, '2026-12-18 00:00:00', 'Evidencia suministrador Ed. 3', 'evidencia-sum.pdf', 'No', 'Sí'),
        (2, 1, 2, 3, '2026-12-19 00:00:00', 'Acta seguimiento R001', 'acta-r001.pdf', 'Sí', 'No')
    `.execute(bd.db);

    await sql`
      INSERT INTO gestion_riesgos_legacy.tbcambios
        (idcambio, idproyecto, edicioninicial, edicionfinal, riesgo, nombrecampo, descripcion, fecharegistro)
      VALUES
        (1, 1, 2, 3, 'R001', 'valoracion', 'Revisión de valoración tras hitos de proveedor.', '2026-12-20 09:30:00')
    `.execute(bd.db);

    const resAnexos = await app.inject({
      url: "/api/gestiones/1/anexos?edicionId=2",
      headers: await cabecerasCalidad(),
    });
    expect(resAnexos.statusCode).toBe(200);
    expect(resAnexos.json().total).toBe(2);

    const resAnexosRiesgo = await app.inject({
      url: "/api/gestiones/1/anexos?riesgoId=3",
      headers: await cabecerasCalidad(),
    });
    expect(resAnexosRiesgo.statusCode).toBe(200);
    expect(resAnexosRiesgo.json().total).toBe(1);
    expect(resAnexosRiesgo.json().anexos[0].evidenciaUte).toBe(true);

    const resCambios = await app.inject({
      url: "/api/gestiones/1/cambios",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resCambios.statusCode).toBe(200);
    expect(resCambios.json().total).toBe(1);
    expect(resCambios.json().cambios[0]).toMatchObject({
      edicionInicial: 2,
      edicionFinal: 3,
      riesgo: "R001",
      nombreCampo: "valoracion",
    });

    const res403Cambios = await app.inject({
      url: "/api/gestiones/1/cambios",
      headers: await cabecerasTecnicoSinProyecto(),
    });
    expect(res403Cambios.statusCode).toBe(403);
  });
});
