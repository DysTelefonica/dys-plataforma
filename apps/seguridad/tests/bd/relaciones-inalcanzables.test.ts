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
import { resumenRegistroSchema } from "../../src/shared/buscador.js";
import { fichaRegistroSchema } from "../../src/shared/ficha.js";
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
      expect(filas[0]?.[9]).toBe("#1 · BUZÓN TE_Seguridad_Industrial");
    }
  });

  it("lists a pair stored twice and a missing record, and removes only the chosen relation", async () => {
    const headers = await cabeceras();
    // Old data, next to the seeded 5/1 -> 13/1: the same pair the other way round, and a record that is gone.
    const { rows } = await sql<{ id: number }>`INSERT INTO seguridad_legacy.tb0registrosrelacionados
      (idtiporegistroarelacionar, idregistroarelacionar, idtiporegistrorelacionado, idregistrorelacionado)
      VALUES (13, 1, 5, 1), (18, 999, 13, 1) RETURNING idregistrorelacion::int AS id`.execute(bd.db);
    const [repetida, perdida] = rows.map((r) => r.id);

    const leer = async (url: string) => (await app.inject({ url, headers })).json();
    const ficha = async () =>
      fichaRegistroSchema.parse(await leer("/api/registros/13/1")).relaciones;
    const listas = [
      await ficha(),
      resumenRegistroSchema.parse(await leer("/api/registros/13/1/resumen")).relaciones,
      detalleRelacionesSchema.parse(await leer("/api/relaciones/13/1")).relacionados,
    ];
    for (const lista of listas) {
      expect(
        lista.map((r) => [r.idRelacion, r.idTipo, r.idRegistro, r.direccion, r.noEncontrado]),
      ).toEqual([
        [2, 5, 1, "destino", undefined],
        [repetida, 5, 1, "origen", undefined],
        [perdida, 18, 999, "destino", true],
      ]);
    }

    for (const [quitada, quedan] of [
      [repetida, [2, perdida]],
      [perdida, [2]],
    ] as const) {
      const url = `/api/registros/13/1/relaciones/${quitada}`;
      expect((await app.inject({ method: "DELETE", url, headers })).statusCode).toBe(204);
      expect((await ficha()).map((r) => r.idRelacion)).toEqual(quedan);
    }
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
});
