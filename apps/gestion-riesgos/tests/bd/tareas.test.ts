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

const cabecerasTecnico = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: String(REPARTO_PROPIO.tecnico1.id), nombre: REPARTO_PROPIO.tecnico1.nombre },
  ),
});

describe("bandejas de tareas pendientes (/api/tareas y /api/tareas/resumen, BD)", () => {
  it("calcula las 7 categorías de Calidad y el resumen sin consultar tablas de caché [GR-122/bandeja-de-calidad] [GR-152/calcular-caducadas-y-proximas]", async () => {
    const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectos
      SET fechamaxproximapublicacion = ${`${ayer} 00:00:00`}
      WHERE idproyecto = 1
    `.execute(bd.db);

    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgos
      SET codriesgobiblioteca = 'R-PR-30',
          mitigacion = 'Aceptar',
          fechajustificacionaceptacionriesgo = ${`${ayer} 00:00:00`}
      WHERE idriesgo = 3
    `.execute(bd.db);

    await sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosmaterializaciones
        (id, idproyecto, codigoriesgo, fecha, idedicion, esmaterializacion, idnc, paranc, estado)
      VALUES
        (10, 1, 'R001', ${`${ayer} 00:00:00`}, 2, 'Sí', null, null, 'Pendiente de decisión')
    `.execute(bd.db);

    const res = await app.inject({
      url: "/api/tareas?alcance=mias",
      headers: await cabecerasCalidad(),
    });
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json();
    expect(cuerpo.perfil).toBe("calidad");
    expect(cuerpo.alcance).toBe("mias");
    expect(cuerpo.categorias).toHaveLength(7);

    const porClave = Object.fromEntries(
      cuerpo.categorias.map((c: { clave: string; total: number }) => [c.clave, c.total]),
    );
    expect(porClave.EDICIONESCADUCADAS).toBeGreaterThanOrEqual(1);
    expect(porClave.RIESGOSPENDIENTESRETIPIFICAR).toBeGreaterThanOrEqual(1);
    expect(porClave.RIESGOSACEPTADOSPORVISAR).toBeGreaterThanOrEqual(1);
    expect(porClave.RIESGOSMATERIALIZADOSPORDECIDIR).toBe(1);

    const resResumen = await app.inject({
      url: "/api/tareas/resumen?alcance=mias",
      headers: await cabecerasCalidad(),
    });
    expect(resResumen.statusCode).toBe(200);
    expect(resResumen.json()).toEqual({ total: cuerpo.total, urgentes: cuerpo.urgentes });
  });

  it("calcula las 4 categorías de Técnico acotadas a sus proyectos autorizados [GR-118/bandeja-del-tecnico] [GR-152/calcular-caducadas-y-proximas]", async () => {
    const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET propuestarechazadaporcalidadfecha = ${`${ayer} 00:00:00`},
          propuestarechazadaporcalidadmotivo = 'Revisar evidencias de suministrador'
      WHERE idedicion = 2
    `.execute(bd.db);

    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgos
      SET fechajustificacionretiroriesgo = ${`${ayer} 00:00:00`},
          fecharechazoretiroporcalidad = ${`${ayer} 00:00:00`}
      WHERE idriesgo = 3
    `.execute(bd.db);

    const res = await app.inject({
      url: "/api/tareas",
      headers: await cabecerasTecnico(),
    });
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json();
    expect(cuerpo.perfil).toBe("tecnico");
    expect(cuerpo.categorias).toHaveLength(4);

    const porClave = Object.fromEntries(
      cuerpo.categorias.map((c: { clave: string; total: number }) => [c.clave, c.total]),
    );
    expect(porClave.EDICIONESPROPUESTASRECHAZADAS).toBe(1);
    expect(porClave.RIESGOSRETIRADOSRECHAZADOS).toBe(1);

    const resResumen = await app.inject({
      url: "/api/tareas/resumen",
      headers: await cabecerasTecnico(),
    });
    expect(resResumen.statusCode).toBe(200);
    expect(resResumen.json().total).toBe(cuerpo.total);
  });
});
