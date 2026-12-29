import { createLogger } from "@dys/registro";
import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import {
  respuestaOpcionesTipoSchema,
  respuestaRegistrosSchema,
  respuestaTiposSchema,
  resumenRegistroSchema,
} from "../../src/shared/buscador.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("buscador unificado, búsquedas avanzadas y exportación sobre PostgreSQL", () => {
  let bd: BdTemporal;
  let claves: Claves;
  let app: FastifyInstance;

  beforeEach(async () => {
    bd = await crearBd(true);
    await sembrar(bd.db);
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

  const cabeceras = async () => ({ [CABECERA_PASE]: await firmarPase(claves) });

  it("GET /api/tipos devuelve los 21 tipos con descripción y excluye el ID 14", async () => {
    const res = await app.inject({ url: "/api/tipos", headers: await cabeceras() });
    expect(res.statusCode).toBe(200);
    const datos = respuestaTiposSchema.parse(res.json());
    expect(datos.tipos).toHaveLength(21);
    expect(datos.tipos.some((t) => t.id === 14)).toBe(false);
    expect(datos.tipos[0]?.descripcion).toContain("integración");
  });

  it("GET /api/tipos/:id/opciones incluye opciones estáticas en ID 13 y valores reales en ID 22", async () => {
    const headers = await cabeceras();

    const res13 = await app.inject({ url: "/api/tipos/13/opciones", headers });
    expect(res13.statusCode).toBe(200);
    const op13 = respuestaOpcionesTipoSchema.parse(res13.json());
    expect(op13.opciones.modoentradacorrespondencia).toEqual(
      expect.arrayContaining(["Correo Postal", "Mano", "Buzón", "Correo certificado"]),
    );
    expect(op13.opciones.modosalidacorrespondencia).toEqual(
      expect.arrayContaining(["Correo Postal", "Mano", "Buzón", "Valija"]),
    );

    const res22 = await app.inject({ url: "/api/tipos/22/opciones", headers });
    expect(res22.statusCode).toBe(200);
    const op22 = respuestaOpcionesTipoSchema.parse(res22.json());
    expect(op22.opciones.clasificacionauditoria).toEqual(
      expect.arrayContaining(["General", "Técnica"]),
    );
    expect(op22.opciones.soportenormativa).toContain("Digital");
  });

  it("GET /api/registros aplica búsqueda sin tildes, fechas semiabiertas, jurídicas y filtros de tipo", async () => {
    const headers = await cabeceras();

    const vacio = await app.inject({ url: "/api/registros", headers });
    expect(respuestaRegistrosSchema.parse(vacio.json())).toMatchObject({
      filas: [],
      total: 0,
      requiereFiltro: true,
    });

    // Accent-insensitive search across all 21 types ("integracion" matches "integración")
    const acento = await app.inject({ url: "/api/registros?q=integracion", headers });
    const resAcento = respuestaRegistrosSchema.parse(acento.json());
    expect(resAcento.requiereFiltro).toBe(false);
    expect(resAcento.total).toBeGreaterThanOrEqual(2);
    expect(resAcento.filas.some((f) => f.idTipo === 1 && f.adjuntos === 1)).toBe(true);

    // Jurídicas AND-combination: type 2 row 2 has both TdE and TME = 'Sí'
    const jur = await app.inject({ url: "/api/registros?tde=1&tme=1", headers });
    const resJur = respuestaRegistrosSchema.parse(jur.json());
    expect(resJur.filas.every((f) => f.juridicas.tde && f.juridicas.tme)).toBe(true);
    expect(resJur.filas.some((f) => f.idTipo === 2 && f.id === 2)).toBe(true);

    // Single-type advanced filter on ID 22 normativas
    const campos = encodeURIComponent(JSON.stringify({ clasificacionauditoria: "tecnica" }));
    const norm = await app.inject({ url: `/api/registros?tipo=22&campos=${campos}`, headers });
    const resNorm = respuestaRegistrosSchema.parse(norm.json());
    expect(resNorm.total).toBe(1);
    expect(resNorm.filas[0]?.id).toBe(2);

    // Half-open date bounds include full day of `hasta`
    const fechas = await app.inject({
      url: "/api/registros?tipo=1&desde=2026-01-10&hasta=2026-01-10",
      headers,
    });
    const resFechas = respuestaRegistrosSchema.parse(fechas.json());
    expect(resFechas.total).toBe(1);
    expect(resFechas.filas[0]?.id).toBe(1);
  });

  it("GET /api/registros/:idTipo/:id/resumen devuelve campos específicos, adjuntos y relaciones resueltas", async () => {
    const headers = await cabeceras();
    const res = await app.inject({ url: "/api/registros/1/1/resumen", headers });
    expect(res.statusCode).toBe(200);
    const resumen = resumenRegistroSchema.parse(res.json());
    expect(resumen.idTipo).toBe(1);
    expect(resumen.id).toBe(1);
    expect(resumen.campos.find((c) => c.columna === "clasificacion")?.valor).toBe(
      "Difusión Limitada",
    );
    expect(resumen.adjuntos).toHaveLength(1);
    expect(resumen.adjuntos[0]?.nombre).toBe("solicitud-integracion-01.pdf");
    expect(resumen.relaciones).toHaveLength(1);
    expect(resumen.relaciones[0]?.idTipo).toBe(4);
    expect(resumen.relaciones[0]?.asunto).toContain("Solicitud documentación clasificada");
  });

  it("exporta a Excel el catálogo de 21 tipos y los registros filtrados", async () => {
    const headers = await cabeceras();

    const resTipos = await app.inject({ url: "/api/tipos/exportar.xlsx", headers });
    expect(resTipos.statusCode).toBe(200);
    const libroTipos = new ExcelJS.Workbook();
    await libroTipos.xlsx.load(Buffer.from(resTipos.rawPayload) as never);
    expect(libroTipos.worksheets[0]?.rowCount).toBe(22); // header + 21 rows

    const resReg = await app.inject({ url: "/api/registros/exportar.xlsx?tipo=13", headers });
    expect(resReg.statusCode).toBe(200);
    const libroReg = new ExcelJS.Workbook();
    await libroReg.xlsx.load(Buffer.from(resReg.rawPayload) as never);
    expect(libroReg.worksheets[0]?.rowCount).toBe(3); // header + 2 seeded rows
  });
});
