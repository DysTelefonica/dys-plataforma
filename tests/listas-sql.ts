import { sql } from "kysely";
import { FECHA_REFERENCIA } from "../src/server/seed-datos.js";
import type { BdTemporal } from "./pg.js";

/** Condiciones de constructor.bas (getExpedientesEstadoDesconocido ... FaseOfertaPorMuchoTiempo). Jet
 * compara el texto sin distinguir mayúsculas, de ahí el lower(); DateDiff('d') cuenta días de calendario. */
export async function listas(bd: BdTemporal, fecha: string = FECHA_REFERENCIA): Promise<number[]> {
  const hoy = sql`${fecha}::date`;
  const n = async (consulta: ReturnType<typeof sql<{ n: string }>>) =>
    Number((await consulta.execute(bd.db)).rows[0]?.n);
  return [
    await n(sql<{ n: string }>`
      SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes
      WHERE lower(aplicaestado) = 'sí' AND lower(estado) = 'desconocido'`),
    await n(sql<{ n: string }>`
      SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes
      WHERE (fechafincontrato::date - ${hoy}) BETWEEN 0 AND 14
        AND (lower(esbasado) = 'sí' OR lower(esexpediente) = 'sí')`),
    await n(sql<{ n: string }>`
      SELECT count(DISTINCT e.idexpediente) AS n
      FROM expedientes_legacy.tbexpedienteshitos h
      JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = h.idexpediente
      WHERE (h.fechahito::date - ${hoy}) BETWEEN 0 AND 14`),
    await n(sql<{ n: string }>`
      SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes
      WHERE fechainiciocontrato IS NULL AND garantiameses IS NULL AND fechafincontrato IS NULL
        AND fechaadjudicacion IS NOT NULL AND lower(aplicaestado) <> 'no'`),
    await n(sql<{ n: string }>`
      SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes e
      JOIN expedientes_legacy.tbexpedientesconentidades c ON c.idexpediente = e.idexpediente
      WHERE lower(c.cadenacontratistas) = 'tsol' AND lower(e.adjudicado) = 'sí'
        AND e.cods4h IS NULL AND lower(e.aplicatareas4h) <> 'no'`),
    await n(sql<{ n: string }>`
      SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes e
      JOIN expedientes_legacy.tbexpedientesconentidades c ON c.idexpediente = e.idexpediente
      WHERE e.fechaoferta IS NOT NULL AND e.fechaperdida IS NULL AND e.fechadesestimada IS NULL
        AND e.fechaadjudicacion IS NULL AND (${hoy} - e.fechaoferta::date) >= 45`),
  ];
}
