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
      WHERE lower((
          SELECT string_agg(t.v, '|' ORDER BY t.ord)
          FROM (
            SELECT o.v, o.ord, bool_or(o.v <> '') OVER (ORDER BY o.ord) AS iniciada
            FROM (
              SELECT coalesce(nullif(s.nemotecnico, ''), s.nombre, '') AS v,
                     x.idexpedientesuministrador AS ord
              FROM expedientes_legacy.tbexpedientessuministradores x
              JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
              WHERE x.idexpediente = e.idexpediente
                AND x.idpadre IS NULL AND lower(x.contratistaprincipal) = 'sí'
            ) o
          ) t
          WHERE t.iniciada
        )) = 'tsol' AND lower(e.adjudicado) = 'sí'
        AND e.cods4h IS NULL AND lower(e.aplicatareas4h) <> 'no'`),
    await n(sql<{ n: string }>`
      SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes e
      WHERE e.fechaoferta IS NOT NULL AND e.fechaperdida IS NULL AND e.fechadesestimada IS NULL
        AND e.fechaadjudicacion IS NULL AND (${hoy} - e.fechaoferta::date) >= 45`),
  ];
}
