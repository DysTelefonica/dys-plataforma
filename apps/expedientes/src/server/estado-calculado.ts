import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import { ErrorEstadoLegacy, estadoCalculado, estadoTexto } from "../shared/expediente-dominio.js";
import type { Database } from "./db.js";
import { dia } from "./expedientes.js";
import { DESDE_EXPEDIENTE_ENTIDADES } from "./exportar.js";

/** Lo que `estadoCalculado` lee de un expediente. */
export type FilaEstado = {
  fechainiciocontrato: string | null;
  fechafincontrato: string | null;
  fechafingarantia: string | null;
  aplicaestado: string | null;
  fechapreoferta: string | null;
  fechaoferta: string | null;
  fechaadjudicacion: string | null;
  fechadesestimada: string | null;
  fechaperdida: string | null;
  fechafirmacontrato: string | null;
  fechacertificacion: string | null;
  garantiameses: string | number | null;
};

/** Las columnas de `FilaEstado`, con el expediente como `e`. */
export const COLUMNAS_ESTADO = sql`${dia(sql`e.fechainiciocontrato`)} AS fechainiciocontrato,
  ${dia(sql`e.fechafincontrato`)} AS fechafincontrato,
  ${dia(sql`e.fechafingarantia`)} AS fechafingarantia,
  e.aplicaestado, ${dia(sql`e.fechapreoferta`)} AS fechapreoferta,
  ${dia(sql`e.fechaoferta`)} AS fechaoferta,
  ${dia(sql`e.fechaadjudicacion`)} AS fechaadjudicacion,
  ${dia(sql`e.fechadesestimada`)} AS fechadesestimada,
  ${dia(sql`e.fechaperdida`)} AS fechaperdida,
  ${dia(sql`e.fechafirmacontrato`)} AS fechafirmacontrato,
  ${dia(sql`e.fechacertificacion`)} AS fechacertificacion, e.garantiameses`;

/** `ESTADOCalculadoTexto`: el título, o `null` si el cálculo falla (el legacy deja la celda vacía). */
export function estadoDe(f: FilaEstado, hoy: string): string | null {
  try {
    return estadoTexto(estadoCalculado(f, hoy));
  } catch (error) {
    if (error instanceof ErrorEstadoLegacy) return null;
    throw error;
  }
}

/**
 * Los ids que cumplen `donde` y cuyo estado calculado es `estado`, sin distinguir mayúsculas. Si el cálculo de una
 * fila falla, esa fila no cumple ninguno (el Access aborta ahí la búsqueda entera; no se copia).
 */
export async function idsConEstado(
  db: Kysely<Database>,
  donde: RawBuilder<SqlBool>,
  estado: string,
  hoy: string,
): Promise<number[]> {
  const { rows } = await sql<FilaEstado & { id: number }>`
    SELECT e.idexpediente AS id, ${COLUMNAS_ESTADO}
    FROM ${DESDE_EXPEDIENTE_ENTIDADES}
    WHERE ${donde}`.execute(db);
  const buscado = estado.toLowerCase();
  return rows.filter((f) => estadoDe(f, hoy)?.toLowerCase() === buscado).map((f) => f.id);
}
