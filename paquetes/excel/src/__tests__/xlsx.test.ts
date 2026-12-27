import ExcelJS from "exceljs";
import Fastify from "fastify";
import { expect, it } from "vitest";
import { errorDeTope, type LibroXlsx, responderXlsx } from "../index.js";

const LIBRO: LibroXlsx = {
  hoja: "Prueba",
  columnas: [
    { cabecera: "Texto", tipo: "texto", ancho: 40 },
    { cabecera: "Número", tipo: "numero" },
    { cabecera: "Fecha", tipo: "fecha", ancho: 13 },
    { cabecera: "Importe", tipo: "euros" },
    { cabecera: "Convertido", tipo: "texto", convertir: (v) => `<${v}>` },
  ],
};

async function pedir(filas: Record<string, string | number | null>[]) {
  const app = Fastify();
  app.get("/", (_request, reply) => responderXlsx(reply, filas, "prueba.xlsx", LIBRO));
  const res = await app.inject("/");
  await app.close();
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
  const hoja = libro.worksheets[0];
  if (!hoja) throw new Error("sin hoja");
  return { res, hoja };
}

it("escribe la hoja con su cabecera, anchos, formatos y valores", async () => {
  const { res, hoja } = await pedir([
    { c0: "uno", c1: "12", c2: "2026-01-31", c3: 1234.5, c4: "a" },
    { c0: "", c1: null, c2: null, c3: "sin importe", c4: "b" },
  ]);
  expect(res.statusCode).toBe(200);
  expect(res.headers).toMatchObject({
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": 'attachment; filename="prueba.xlsx"',
  });
  const valores = (n: number) => LIBRO.columnas.map((_, i) => hoja.getCell(n, i + 1).value);
  expect(hoja.name).toBe("Prueba");
  expect(hoja.rowCount).toBe(3);
  expect(valores(1)).toEqual(["Texto", "Número", "Fecha", "Importe", "Convertido"]);
  expect(valores(2)).toEqual(["uno", 12, new Date("2026-01-31T00:00:00Z"), 1234.5, "<a>"]);
  expect(valores(3)).toEqual([null, null, null, "sin importe", "<b>"]);
  expect(LIBRO.columnas.map((_, i) => hoja.getColumn(i + 1).width)).toEqual([40, 16, 13, 16, 16]);
  expect([hoja.getCell("C2").numFmt, hoja.getCell("D2").numFmt]).toEqual([
    "dd/mm/yyyy",
    '#,##0.00 "€"',
  ]);
  expect(hoja.getCell("A1").font.bold).toBe(true);
  expect(hoja.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
  expect(hoja.autoFilter).toBe("A1:E1");
});

it.each(["=1+1", "+34 600", "-5", "@nota"])("«%s» es un texto, no una fórmula", async (texto) => {
  const { hoja } = await pedir([{ c0: texto }]);
  const celda = hoja.getCell("A2");
  expect([celda.type, celda.value, celda.formula]).toEqual([
    ExcelJS.ValueType.String,
    texto,
    undefined,
  ]);
});

it("con filas previas y otra hoja, cada una lleva su cabecera debajo de las suyas", async () => {
  const app = Fastify();
  app.get("/", (_request, reply) =>
    responderXlsx(
      reply,
      [{ c0: "uno", c2: "2026-01-31" }],
      "prueba.xlsx",
      { ...LIBRO, previas: ["Título", "=1+1"] },
      { hoja: "Otra", columnas: [{ cabecera: "Suya", tipo: "numero" }], filas: [{ c0: 7 }] },
    ),
  );
  const res = await app.inject("/");
  await app.close();
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
  const [hoja, otra] = libro.worksheets;
  if (!hoja || !otra) throw new Error("faltan hojas");
  expect(libro.worksheets.map((h) => [h.name, h.rowCount])).toEqual([
    ["Prueba", 4],
    ["Otra", 2],
  ]);
  const primeras = [1, 2, 3, 4].map((n) => hoja.getCell(n, 1).value);
  expect(primeras).toEqual(["Título", "=1+1", "Texto", "uno"]);
  expect(hoja.getCell("A2").type).toBe(ExcelJS.ValueType.String);
  expect(hoja.getCell("C4").value).toEqual(new Date("2026-01-31T00:00:00Z"));
  expect([hoja.getCell("A1").font?.bold, hoja.getCell("A3").font.bold]).toEqual([undefined, true]);
  expect(hoja.views[0]).toMatchObject({ state: "frozen", ySplit: 3 });
  expect(hoja.autoFilter).toBe("A3:E3");
  expect([otra.getCell("A1").value, otra.getCell("A2").value]).toEqual(["Suya", 7]);
  expect(otra.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
});

it("el aviso del tope dice qué se exporta, cuántas caben y cuántas hay", () => {
  expect(errorDeTope(12_345, "expedientes")).toBe(
    "La exportación admite como máximo 10.000 expedientes y hay 12.345 con estos filtros. Acota la búsqueda.",
  );
});
