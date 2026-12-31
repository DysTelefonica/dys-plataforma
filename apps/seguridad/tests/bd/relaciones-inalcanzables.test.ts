import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adaptadorAnexosFs } from "@dys/almacen-ficheros";
import { createLogger } from "@dys/registro";
import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { respuestaInalcanzablesSchema } from "../../src/shared/inalcanzables.js";
import { detalleRelacionesSchema, respuestaRelacionesSchema } from "../../src/shared/relaciones.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const MISMO_SITIO = { "sec-fetch-site": "same-origin" };

async function leerHojaXlsx(buffer: Buffer): Promise<ExcelJS.CellValue[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as Parameters<ExcelJS.Workbook["xlsx"]["load"]>[0]);
  const hoja = wb.worksheets[0];
  if (!hoja) throw new Error("Workbook has no worksheet");
  const filas: ExcelJS.CellValue[][] = [];
  hoja.eachRow((row) => {
    filas.push((row.values as ExcelJS.CellValue[]).slice(1));
  });
  return filas;
}

describe("related records overview and unreachable attachments over PostgreSQL", () => {
  let bd: BdTemporal;
  let claves: Claves;
  let app: FastifyInstance;
  let dirAnexos: string;

  beforeEach(async () => {
    bd = await crearBd(true);
    await sembrar(bd.db);
    dirAnexos = await mkdtemp(join(tmpdir(), "seguridad-bd-rel-anexos-"));
    // Seed 3 of the 4 seeded attachments on disk so 1 (`21_00004.pdf`) is unreachable.
    await writeFile(join(dirAnexos, "01_00001.pdf"), Buffer.from("ok1", "utf8"));
    await writeFile(join(dirAnexos, "05_00002.pdf"), Buffer.from("ok2", "utf8"));
    await writeFile(join(dirAnexos, "13_00003.pdf"), Buffer.from("ok3", "utf8"));

    claves = await crearClaves();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db: createDb<Database>(bd.url, logger),
      almacen: adaptadorAnexosFs(dirAnexos),
    });
  });

  afterEach(async () => {
    await app.close();
    await bd.cerrar();
    await rm(dirAnexos, { recursive: true, force: true });
  });

  const cabeceras = async () => ({
    [CABECERA_PASE]: await firmarPase(claves),
    ...MISMO_SITIO,
  });

  it("lists bidirectional related records, returns detail with jurídicas and exports 9-column Excel", async () => {
    const headers = await cabeceras();

    const resLista = await app.inject({ url: "/api/relaciones", headers });
    expect(resLista.statusCode).toBe(200);
    const lista = respuestaRelacionesSchema.parse(resLista.json());
    // Seed has 4 bidirectional links across 8 distinct records.
    expect(lista.total).toBe(8);
    expect(lista.filas).toHaveLength(8);

    const resDetalle = await app.inject({ url: "/api/relaciones/13/1", headers });
    expect(resDetalle.statusCode).toBe(200);
    const detalle = detalleRelacionesSchema.parse(resDetalle.json());
    expect(detalle.registro.idTipo).toBe(13);
    expect(detalle.almacenDisponible).toBe(true);
    expect(detalle.relacionados).toEqual([
      expect.objectContaining({ idTipo: 5, idRegistro: 1, direccion: "destino" }),
    ]);
    expect(detalle.adjuntos).toHaveLength(1);

    const resExp = await app.inject({ url: "/api/relaciones/exportar.xlsx", headers });
    expect(resExp.statusCode).toBe(200);
    const filas = await leerHojaXlsx(resExp.rawPayload);
    expect(filas[0]).toEqual([
      "IDRegistro",
      "IDTipoRegistro",
      "Tipo",
      "Asunto",
      "Fecha",
      "TdE",
      "TME",
      "TSOL",
      "TIS",
    ]);
    expect(filas).toHaveLength(9);
  });

  it("tells the origin of each relation, in the last column, when exported from either record", async () => {
    const headers = await cabeceras();
    // Seeded relation: 5/1 is the origin and 13/1 the related record.
    for (const [desde, otro] of [
      ["5/1", [1, 13]],
      ["13/1", [1, 5]],
    ] as const) {
      const res = await app.inject({ url: `/api/relaciones/${desde}/exportar.xlsx`, headers });
      expect(res.statusCode).toBe(200);
      const [cabecera, ...filas] = await leerHojaXlsx(res.rawPayload);
      expect(cabecera?.slice(8)).toEqual(["TIS", "Origen"]);
      expect(filas).toHaveLength(1);
      expect(filas[0]?.slice(0, 2)).toEqual(otro);
      expect(filas[0]?.[9]).toBe("#1 · Buzón TE");
    }
  });

  it("exports the alias, the legal entities as stored and the date shown in the lists", async () => {
    await sql`UPDATE seguridad_legacy.tbbuzonte SET fechabuzonte = NULL,
        fecharegistro = '2026-05-20 10:30:00',
        juridicatde = NULL, juridicatme = '', juridicatsol = 'No', juridicatis = 'Sí'
      WHERE idbuzonte = 1`.execute(bd.db);
    const headers = await cabeceras();
    for (const url of [
      "/api/relaciones/exportar.xlsx?tipo=5",
      "/api/relaciones/13/1/exportar.xlsx",
    ]) {
      const res = await app.inject({ url, headers });
      const [, fila = []] = await leerHojaXlsx(res.rawPayload);
      expect(Array.from(fila.slice(0, 9), (v) => v ?? null)).toEqual([
        ...[1, 5, "Buzón TE", expect.any(String), new Date("2026-05-20T00:00:00Z")],
        ...[null, null, "No", "Sí"],
      ]);
    }
    const esperado = {
      fecha: "2026-05-20",
      juridicas: { tde: false, tme: false, tsol: false, tis: true },
    };
    const lista = await app.inject({ url: "/api/relaciones?tipo=5", headers });
    expect(lista.json().filas).toMatchObject([esperado]);
    const propio = await app.inject({ url: "/api/relaciones/5/1", headers });
    expect(propio.json().registro).toMatchObject(esperado);
    const relacionado = await app.inject({ url: "/api/relaciones/13/1", headers });
    expect(relacionado.json().relacionados).toMatchObject([esperado]);
  });

  it("detects unreachable attachments on demand and exports Excel without server path leakage", async () => {
    const headers = await cabeceras();

    const res = await app.inject({
      method: "POST",
      url: "/api/anexos-inalcanzables/comprobar",
      headers,
    });
    expect(res.statusCode).toBe(200);
    const datos = respuestaInalcanzablesSchema.parse(res.json());
    expect(datos.totalRevisados).toBe(4);
    expect(datos.totalAccesibles).toBe(3);
    expect(datos.totalInalcanzables).toBe(1);
    expect(datos.elementos[0]).toEqual(
      expect.objectContaining({
        idAdjunto: 4,
        idTipo: 21,
        tipoAlias: "ENS",
        tabla: "tbensserviciostelefonica",
        idRegistro: 1,
        nombreAlmacen: "21_00004.pdf",
        motivo: "no-encontrado",
      }),
    );

    const resExp = await app.inject({
      url: "/api/anexos-inalcanzables/exportar.xlsx",
      headers,
    });
    expect(resExp.statusCode).toBe(200);
    const filas = await leerHojaXlsx(resExp.rawPayload);
    expect(filas[0]).toEqual([
      "NombreTabla",
      "IDRegistro",
      "Tipo",
      "IDAdjunto",
      "NombreAdjuntoLocal",
      "CodigoAlmacen",
      "FechaAdjunto",
      "Cifrado",
      "Motivo",
    ]);
    expect(filas).toHaveLength(2);
    expect(JSON.stringify(filas)).not.toContain(dirAnexos);
  });

  it("counts the unreachable attachments, also while viewing as another person, and never makes a number up", async () => {
    const url = "/api/anexos-inalcanzables/recuento";
    const viendo = {
      [CABECERA_PASE]: await firmarPase(claves, undefined, {
        suplantacion: {
          actor_id_lanzadera: "7",
          actor_nombre: "Persona Prueba09",
          modo: "ver",
        },
      }),
    };
    for (const headers of [await cabeceras(), viendo]) {
      const res = await app.inject({ url, headers });
      expect([res.statusCode, res.json()]).toEqual([
        200,
        { totalRevisados: 4, totalAccesibles: 3, totalInalcanzables: 1 },
      ]);
    }

    // Several people opening the home page at once share one check; the next one is new.
    let miradas = 0;
    let espera: Promise<unknown> | undefined;
    const real = adaptadorAnexosFs(dirAnexos);
    const contada = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db: createDb<Database>(bd.url, logger),
      almacen: {
        ...real,
        existe: async (clave) => {
          miradas += 1;
          await espera;
          return real.existe(clave);
        },
      },
    });
    try {
      const pedir = () => contada.inject({ url, headers: viendo });
      expect((await pedir()).json()).toMatchObject({ totalInalcanzables: 1 });
      const deUna = miradas;
      expect(deUna).toBeGreaterThan(0);
      // Slow enough for the three to arrive while the first one is still looking.
      espera = new Promise((sigue) => setTimeout(sigue, 500));
      const juntas = await Promise.all([pedir(), pedir(), pedir()]);
      expect(juntas.map((r) => r.json().totalInalcanzables)).toEqual([1, 1, 1]);
      expect(miradas).toBe(2 * deUna);
    } finally {
      await contada.close();
    }

    await writeFile(join(dirAnexos, "21_00004.pdf"), Buffer.from("ok4", "utf8"));
    const ninguno = await app.inject({ url, headers: viendo });
    expect(ninguno.json()).toMatchObject({ totalInalcanzables: 0 });

    await rm(dirAnexos, { recursive: true });
    const caido = await app.inject({ url, headers: viendo });
    expect([caido.statusCode, caido.json()]).toEqual([
      503,
      { error: "El almacén de documentos no está disponible temporalmente." },
    ]);
  });
});
