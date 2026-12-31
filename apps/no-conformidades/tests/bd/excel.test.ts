import { createLogger } from "@dys/registro";
import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const HOY = hoyEnMadrid();
const dia = (n: number) => new Date(Date.parse(`${HOY}T00:00:00Z`) + n * 86_400_000);

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let lineas: string[] = [];
const sink = { write: (linea: string) => void lineas.push(linea) };
const logger = createLogger({
  serviceName: "prueba",
  environment: "test",
  level: "DEBUG",
  stdout: sink,
  stderr: sink,
});

beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, HOY);
  // Lo guardado no está al día, y un texto parece una fórmula.
  await sql`UPDATE noconformidades_legacy.tbnoconformidades SET descripcion = '=1+1',
    detectadopor = 'Provedor', estado = 'REGISTRADA', fechacierre = NULL, fprevcierre = NULL
    WHERE idnoconformidad = 9`.execute(bd.db);
  await sql`UPDATE noconformidades_legacy.tbncaccionesrealizadas SET fechafinprevista = ${dia(9)}
    WHERE idaccionrealizada = 1611`.execute(bd.db);
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    // Su propia conexión: la cierra la aplicación.
    db: createDb<Database>(bd.url, logger),
  });
});
afterAll(async () => {
  await app.close();
  await bd.cerrar();
});

const pedir = async (ruta: string, permisos?: object) =>
  app.inject({
    url: `/api/nc-proyecto${ruta}`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, permisos) },
  });
async function hojaDe(consulta: string) {
  const res = await pedir(`/exportar.xlsx${consulta}`);
  expect(res.statusCode).toBe(200);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
  const hoja = libro.worksheets[0];
  if (!hoja) throw new Error("sin hoja");
  const fila = (n: number) => Array.from({ length: 10 }, (_, i) => hoja.getCell(n, i + 1).value);
  const codigos = Array.from({ length: hoja.rowCount - 1 }, (_, i) => fila(i + 2)[0]);
  return { res, hoja, fila, codigos };
}

it("lleva las diez columnas del Access, con lo calculado y no lo guardado", async () => {
  const { res, hoja, fila } = await hojaDe("?codigo=NC0009");
  expect(res.headers["content-disposition"]).toMatch(
    new RegExp(
      `^attachment; filename="Informe_GENERAL_${HOY.replaceAll("-", "_")}_\\d{6}\\.xlsx"$`,
    ),
  );
  expect(hoja.name).toBe("No conformidades de proyecto");
  expect(fila(1)).toEqual([
    "Código NC",
    "Descripción",
    "Expediente",
    "Resp. Calidad",
    "Estado",
    "F. Apertura",
    "F. Prev. Cierre",
    "F. Cierre",
    "Tipología",
    "Detectado Por",
  ]);
  expect(fila(2)).toEqual([
    "NC0009",
    "=1+1",
    // Solo el nemotécnico, no el texto de la lista.
    "PRUEBA DOS",
    "Persona Prueba04",
    "Cerrada",
    dia(-200),
    dia(-120),
    dia(-120),
    "Tipo de prueba 1",
    "Provedor",
  ]);
  // Un texto, no una fórmula.
  expect([hoja.getCell("B2").type, hoja.getCell("B2").formula]).toEqual([
    ExcelJS.ValueType.String,
    undefined,
  ]);
  expect(hoja.getCell("F2").numFmt).toBe("dd/mm/yyyy");
});

it("una vinculada lleva su propio estado, aunque la lista enseñe el de la original", async () => {
  const { fila } = await hojaDe("?codigo=NC0016");
  expect(fila(2)[4]).toBe("ENEJECUCION");
});

it.each(["?sort=codigo&dir=asc", "?estado=Abiertas", "?q=PRUEBA&sort=estado&dir=desc", ""])(
  "con «%s», las mismas filas y en el mismo orden que la lista, sin páginas",
  async (consulta) => {
    const { codigos } = await hojaDe(consulta);
    const lista = await pedir(`${consulta || "?"}&size=200`);
    expect(codigos).toEqual(lista.json().items.map((i: { codigo: string }) => i.codigo));
    expect(codigos.length).toBeGreaterThan(1);
  },
);

it("sin resultados, solo la cabecera", async () => {
  expect((await hojaDe("?codigo=NADA")).codigos).toEqual([]);
});

it("401 sin pase, 403 sin acceso y 400 si un parámetro no vale", async () => {
  expect((await app.inject({ url: "/api/nc-proyecto/exportar.xlsx" })).statusCode).toBe(401);
  expect((await pedir("/exportar.xlsx", {})).statusCode).toBe(403);
  const res = await pedir("/exportar.xlsx?estado=OTRO&page=2");
  expect([res.statusCode, res.json()]).toEqual([
    400,
    { error: "Parámetros no válidos: estado, consulta." },
  ]);
});

it("queda anotado cuántas se han exportado, sin lo que se ha buscado", async () => {
  lineas = [];
  await hojaDe("?descripcion=algunapalabra");
  const registro = lineas.join("");
  expect(registro).toContain("nc_proyecto.export_xlsx");
  expect(registro).not.toMatch(/algunapalabra|Persona/);
});

it("por encima de 10.000 responde 400 y dice cuántas hay", async () => {
  await sql`INSERT INTO noconformidades_legacy.tbnoconformidades
    (idnoconformidad, codigonoconformidad, expediente)
    SELECT 20000 + g, 'T' || g, '' FROM generate_series(1, 10001) g`.execute(bd.db);
  const res = await pedir("/exportar.xlsx");
  expect([res.statusCode, res.json()]).toEqual([
    400,
    {
      error:
        "La exportación admite como máximo 10.000 no conformidades y hay 10.017 con estos filtros. Acota la búsqueda.",
    },
  ]);
});
