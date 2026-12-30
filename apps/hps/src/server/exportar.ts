import {
  type ColumnaXlsx,
  errorDeTope,
  type LibroXlsx,
  MAX_FILAS_EXPORTACION,
  responderXlsx,
} from "@dys/excel";
import type { FastifyReply } from "fastify";
import type { Resultado } from "./consultas.js";

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/;

function normalizarCelda(valor: unknown): string | number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : String(valor);
  if (typeof valor === "boolean") return valor ? "Sí" : "No";
  const texto = String(valor);
  if (FECHA_ISO.test(texto)) return texto.slice(0, 10);
  return texto;
}

function tipoColumna(filas: Record<string, unknown>[], id: string): ColumnaXlsx["tipo"] {
  for (const fila of filas) {
    const valor = fila[id];
    if (valor === null || valor === undefined || valor === "") continue;
    if (valor instanceof Date) return "fecha";
    if (typeof valor === "number") return "numero";
    if (typeof valor === "string" && FECHA_ISO.test(valor)) return "fecha";
    return "texto";
  }
  return "texto";
}

/** Exports one read-only rail query result as a streamed `.xlsx` workbook via `@dys/excel`. */
export function exportarResultadoXlsx(reply: FastifyReply, preset: string, resultado: Resultado) {
  if (resultado.filas.length > MAX_FILAS_EXPORTACION) {
    return reply.code(400).send({ error: errorDeTope(resultado.filas.length, "registros") });
  }

  const columnas: ColumnaXlsx[] = resultado.columnas.map((c) => {
    const tipo = tipoColumna(resultado.filas, c.id);
    return {
      cabecera: c.etiqueta,
      tipo,
      ancho: tipo === "fecha" ? 14 : tipo === "numero" ? 12 : 24,
    };
  });

  const filas = resultado.filas.map((fila) => {
    const salida: Record<string, string | number | null> = {};
    for (const [i, col] of resultado.columnas.entries()) {
      salida[`c${i}`] = normalizarCelda(fila[col.id]);
    }
    return salida;
  });

  const definicion: LibroXlsx = {
    hoja: "Consultas HPS",
    columnas,
    previas: [resultado.titulo],
  };

  return responderXlsx(reply, filas, `hps-consulta-${preset}.xlsx`, definicion);
}
