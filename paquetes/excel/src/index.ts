import { PassThrough } from "node:stream";
import ExcelJS from "exceljs";
import type { FastifyReply } from "fastify";

/** Tope de filas de una exportación; por encima, 400 y se pide acotar la búsqueda. */
export const MAX_FILAS_EXPORTACION = 10_000;

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

type Tipo = "texto" | "numero" | "fecha" | "euros";
type Valor = string | number | null;

export type ColumnaXlsx = {
  cabecera: string;
  tipo: Tipo;
  ancho?: number;
  /** Lo que se escribe en la celda cuando no es el valor tal cual de la BD. */
  convertir?: (valor: Valor) => Valor;
};
export type LibroXlsx = {
  hoja: string;
  columnas: ColumnaXlsx[];
  /** Textos encima de la cabecera, uno por fila. */
  previas?: string[];
};
type Filas = Record<string, Valor>[];
/** Otra hoja del mismo libro, con sus filas. */
export type HojaXlsx = LibroXlsx & { filas: Filas };

const FORMATO: Record<Tipo, string | undefined> = {
  texto: undefined,
  numero: undefined,
  fecha: "dd/mm/yyyy",
  euros: '#,##0.00 "€"',
};

/**
 * El valor de la celda: `YYYY-MM-DD` es una fecha de verdad (a medianoche UTC) y no un texto. Un texto se guarda como
 * texto aunque empiece por «=»: nunca es una fórmula.
 */
function celda(columna: ColumnaXlsx, bruto: Valor): ExcelJS.CellValue {
  const valor = columna.convertir ? columna.convertir(bruto) : bruto;
  if (valor === null || valor === "") return null;
  if (columna.tipo === "fecha") return new Date(`${valor}T00:00:00Z`);
  if (columna.tipo === "numero" || columna.tipo === "euros") {
    const n = Number(valor);
    return Number.isFinite(n) ? n : String(valor);
  }
  return String(valor);
}

/** El 400 de una exportación por encima del tope; `que` es lo que se exporta, en plural. */
export const errorDeTope = (total: number, que: string) => {
  const n = (x: number) => x.toLocaleString("es-ES");
  return `La exportación admite como máximo ${n(MAX_FILAS_EXPORTACION)} ${que} y hay ${n(total)} con estos filtros. Acota la búsqueda.`;
};

function escribirHoja(
  libro: ExcelJS.stream.xlsx.WorkbookWriter,
  { hoja: nombre, columnas, previas = [] }: LibroXlsx,
  filas: Filas,
): void {
  const row = previas.length + 1;
  const hoja = libro.addWorksheet(nombre, { views: [{ state: "frozen", ySplit: row }] });
  hoja.columns = columnas.map((c) => ({
    width: c.ancho ?? 16,
    style: FORMATO[c.tipo] ? { numFmt: FORMATO[c.tipo] } : {},
  }));
  hoja.autoFilter = { from: { row, column: 1 }, to: { row, column: columnas.length } };
  for (const texto of previas) hoja.addRow([texto]).commit();
  const cabecera = hoja.addRow(columnas.map((c) => c.cabecera));
  cabecera.font = { bold: true };
  cabecera.commit();
  for (const fila of filas) {
    hoja.addRow(columnas.map((c, i) => celda(c, fila[`c${i}`] ?? null))).commit();
  }
  hoja.commit();
}

/**
 * Responde con el libro xlsx de las filas (columnas `c0..cN`, en el orden de `definicion.columnas`) y, detrás, las
 * hojas de `otras`.
 */
export function responderXlsx(
  reply: FastifyReply,
  rows: Filas,
  nombre: string,
  definicion: LibroXlsx,
  ...otras: HojaXlsx[]
) {
  // El libro se escribe en flujo: la respuesta empieza sin esperar a tenerlo entero en memoria.
  const flujo = new PassThrough();
  const libro = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: flujo, useStyles: true });
  escribirHoja(libro, definicion, rows);
  for (const otra of otras) escribirHoja(libro, otra, otra.filas);
  libro.commit().catch((error: Error) => flujo.destroy(error));

  return reply
    .header("Content-Type", XLSX)
    .header("Content-Disposition", `attachment; filename="${nombre}"`)
    .send(flujo);
}
