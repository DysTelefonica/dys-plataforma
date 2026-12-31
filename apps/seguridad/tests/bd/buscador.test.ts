import { createLogger } from "@dys/registro";
import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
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
import { TIPOS_CERTIFICADOS } from "../../src/shared/tipos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

/** The columns with a list of values already used in the legacy forms and advanced searches (`setColCombos`). */
const COMBOS_LEGACY: Record<number, string[]> = {
  1: ["refdelcontratomatclasificadosintegracion", "clasificacion"],
  2: ["destinatariomatclasificadoreciboentrega", "clasificacion"],
  3: ["destinatariomatclasificadorecibotransporte", "clasificacion"],
  4: ["empresasolicitasoldocclas", "solicitantesoldocclas"],
  5: ["remitentebuzonte", "destinatariobuzonte"],
  6: ["remitentenombramientojs", "destinatarionombramientojs"],
  7: [
    "subtipoelevaciongradohsem",
    "remitenteelevaciongradohsem",
    "destinatarioelevaciongradohsem",
    "gradoelevaciongradohsem",
    "soporteelevaciongradohsem",
    "ubicacionelevaciongradohsem",
  ],
  8: ["ubicacionseguridadedificio", "soporteseguridadedificio"],
  9: [
    "remitenteinformeseguimiento",
    "destinatarioinformeseguimiento",
    "ubicacioninformeseguimiento",
    "soporteinformeseguimiento",
  ],
  10: ["remitenteacreditacionsistema", "destinatarioacreditacionsistema"],
  11: [],
  12: ["remitentelistadodocumentacionclasificada", "destinatariolistadodocumentacionclasificada"],
  13: [
    "soportecorrespondencia",
    "remitentecorrespondencia",
    "destinatariocorrespondencia",
    "ubicacioncorrespondencia",
    "tipocorrespondenciaacreditacionsistema",
  ],
  15: [],
  16: [],
  17: [],
  18: [
    "emisorautorcertificado",
    "destinatariocertificado",
    "ubicacioncertificado",
    "soportecertificado",
  ],
  19: ["ubicacionpoderesseguridad", "soportepoderesseguridad"],
  20: ["ubicacionplanseguridad", "soporteplanseguridad"],
  21: ["responsableproyecto"],
  22: [],
};
/** Lists that the web already had apart from those: their combo boxes are not filled by `setColCombos`. */
const OTRAS_LISTAS: Record<number, string[]> = {
  13: ["modoentradacorrespondencia", "modosalidacorrespondencia"],
  22: ["clasificacionauditoria", "soportenormativa"],
};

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

  it("GET /api/tipos/:id/opciones devuelve los valores ya usados de las columnas con desplegable, y de ninguna más", async () => {
    const headers = await cabeceras();
    expect(TIPOS_CERTIFICADOS.map((t) => String(t.id))).toEqual(Object.keys(COMBOS_LEGACY));
    for (const { id, tabla, pk } of TIPOS_CERTIFICADOS) {
      const columnas = COMBOS_LEGACY[id] ?? [];
      for (const [i, columna] of columnas.entries()) {
        await sql`UPDATE ${sql.table(`seguridad_legacy.${tabla}`)} SET ${sql.ref(columna)} =
          CASE ${sql.ref(pk)} WHEN 1 THEN ${`Valor ${i}`} ELSE NULL END`.execute(bd.db);
      }
      const res = await app.inject({ url: `/api/tipos/${id}/opciones`, headers });
      expect(res.statusCode).toBe(200);
      const { opciones } = respuestaOpcionesTipoSchema.parse(res.json());
      const esperadas = [...columnas, ...(OTRAS_LISTAS[id] ?? [])];
      expect(Object.keys(opciones).sort(), `tipo ${id}`).toEqual(esperadas.sort());
      for (const [i, columna] of (COMBOS_LEGACY[id] ?? []).entries()) {
        expect(opciones[columna], columna).toEqual([`Valor ${i}`]);
      }
    }
  });

  it("los campos de texto con sugerencias se siguen buscando por una parte del valor", async () => {
    const campos = encodeURIComponent(JSON.stringify({ remitentecorrespondencia: "ORGANISMO" }));
    const res = await app.inject({
      url: `/api/registros?tipo=13&campos=${campos}`,
      headers: await cabeceras(),
    });
    expect(respuestaRegistrosSchema.parse(res.json()).filas.map((f) => f.id)).toEqual([1]);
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

  const celdas = async (url: string) => {
    const res = await app.inject({ url, headers: await cabeceras() });
    expect(res.statusCode, res.body).toBe(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(Buffer.from(res.rawPayload) as never);
    const filas: unknown[][] = [];
    libro.worksheets[0]?.eachRow((f) => filas.push((f.values as unknown[]).slice(1)));
    return filas;
  };
  const buscar = async (query: string) =>
    respuestaRegistrosSchema.parse(
      (await app.inject({ url: `/api/registros?${query}`, headers: await cabeceras() })).json(),
    ).filas;

  it("si la fecha principal está vacía muestra otra del tipo y, si no hay, la de registro; el filtro mira la principal", async () => {
    for (const { id, tabla, pk, fecha, campos } of TIPOS_CERTIFICADOS) {
      const fechas = [fecha, ...campos.filter((c) => c.tipo === "fecha").map((c) => c.columna)];
      await sql`UPDATE ${sql.table(`seguridad_legacy.${tabla}`)}
        SET ${sql.join(fechas.map((f) => sql`${sql.ref(f)} = NULL`))},
          fecharegistro = '2026-05-20 10:30:00'
        WHERE ${sql.ref(pk)} = 1`.execute(bd.db);
      const fila = (await buscar(`tipo=${id}`)).find((f) => f.id === 1);
      expect(fila?.fecha, `tipo ${id}`).toBe("2026-05-20");
    }
    await sql`UPDATE seguridad_legacy.tbmatclasificadosintegracion
      SET fecharecibidomatclasificadosintegracion = '2026-05-10'
      WHERE idsmatclasificadosintegracion = 1`.execute(bd.db);
    expect((await buscar("tipo=1")).find((f) => f.id === 1)?.fecha).toBe("2026-05-10");

    await sql`UPDATE seguridad_legacy.tbacreditacionsistema SET
        fechaacreditacionsistema = CASE idacreditacionsistema WHEN 1 THEN date '2026-06-01' END,
        fechaentradaacreditacionsistema = CASE idacreditacionsistema WHEN 1 THEN date '2026-01-01' END,
        fechasalidaacreditacionsistema = '2026-05-25'`.execute(bd.db);
    const esperadas = [
      [2, "2026-05-25"],
      [1, "2026-06-01"],
    ];
    const asc = await buscar("tipo=10&orden=fecha_asc");
    expect(asc.map((f) => [f.id, f.fecha])).toEqual(esperadas);
    const [, ...excel] = await celdas("/api/registros/exportar.xlsx?tipo=10&orden=fecha_asc");
    expect(excel.map((f) => [f[0], (f[4] as Date).toISOString().slice(0, 10)])).toEqual(esperadas);
    expect((await buscar("tipo=10&desde=2026-05-01")).map((f) => f.id)).toEqual([1]);

    const headers = await cabeceras();
    const resumen = await app.inject({ url: "/api/registros/10/2/resumen", headers });
    expect(resumen.json()).toMatchObject({ fecha: "2026-05-25", fechaRegistro: "2026-03-06" });
    // The related record 10/1, seen from 18/1.
    await sql`UPDATE seguridad_legacy.tbacreditacionsistema SET fechaacreditacionsistema = NULL
      WHERE idacreditacionsistema = 1`.execute(bd.db);
    const relacionado = await app.inject({ url: "/api/registros/18/1/resumen", headers });
    expect(relacionado.json().relaciones).toMatchObject([{ idTipo: 10, fecha: "2026-01-01" }]);
    // The record page shows what is stored.
    const ficha = await app.inject({ url: "/api/registros/10/2", headers });
    expect(ficha.json().fecha).toBeNull();
    // But its related records are a list.
    const panel = await app.inject({ url: "/api/registros/18/1", headers });
    expect(panel.json().relaciones).toMatchObject([{ idTipo: 10, fecha: "2026-01-01" }]);
  });

  it("los Excel llevan el alias del tipo, y el del catálogo solo los tipos pedidos", async () => {
    expect(await celdas("/api/registros/exportar.xlsx?tipo=5&q=01")).toEqual([
      ["IDRegistro", "IDTipoRegistro", "Tipo", "Asunto", "Fecha"],
      [1, 5, "Buzón TE", expect.any(String), expect.any(Date)],
    ]);
    const cabecera = ["IDTipoRegistro", "TipoRegistro", "Descripción"];
    expect(await celdas("/api/tipos/exportar.xlsx?ids=6,1")).toEqual([
      cabecera,
      [1, "Integración", "Solicitudes de integración de material clasificado."],
      [6, "Nombramiento JS", "Comunicaciones de nombramiento de Jefe de Seguridad."],
    ]);
    expect(await celdas("/api/tipos/exportar.xlsx")).toHaveLength(22);
    for (const ids of ["14", "1,x", ""]) {
      const res = await app.inject({
        url: `/api/tipos/exportar.xlsx?ids=${ids}`,
        headers: await cabeceras(),
      });
      expect(res.statusCode, ids).toBe(400);
    }
  });

  it("encuentra un valor de desplegable guardado con blancos alrededor, y solo ese valor", async () => {
    const guardar = (id: number, valor: string) =>
      sql`UPDATE seguridad_legacy.tbnormativas SET soportenormativa = ${valor}
        WHERE idnormativa = ${id}`.execute(bd.db);
    const hallados = async (soportenormativa: string) => {
      const campos = encodeURIComponent(JSON.stringify({ soportenormativa }));
      return (await buscar(`tipo=22&campos=${campos}`)).map((f) => f.id);
    };
    await guardar(2, "Papel reciclado");
    for (const guardado of ["  Papel", "Papel  ", "\t\u00a0Papel\r\n"]) {
      await guardar(1, guardado);
      const res = await app.inject({ url: "/api/tipos/22/opciones", headers: await cabeceras() });
      expect(res.json().opciones.soportenormativa).toEqual(["Papel", "Papel reciclado"]);
      expect(await hallados("Papel"), JSON.stringify(guardado)).toEqual([1]);
    }
    expect(await hallados("reciclado")).toEqual([]);
  });
});
