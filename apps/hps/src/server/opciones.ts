import { type Kysely, type RawBuilder, sql } from "kysely";
import type { Database } from "./db.js";

/** Option lists of the state query, keyed by the filter (`personal.ts`) that receives the value. */
export type OpcionesEstado = {
  empresatramitadora: string[];
  motivo: string[];
  cadenacontratistas: string[];
};

/**
 * Distinct non-empty values in alphabetical order, ignoring case as the filters do; of the values
 * that only differ in case, the one with the lowest `id` is kept.
 */
const distintos = (
  valor: RawBuilder<unknown>,
  id: string,
  origen: RawBuilder<unknown>,
) => sql`ARRAY(
  SELECT (array_agg(valor ORDER BY id))[1]
  FROM (SELECT ${valor} AS valor, ${sql.ref(id)} AS id FROM ${origen}) v
  WHERE valor <> '' GROUP BY lower(valor) ORDER BY lower(valor))`;

/**
 * Processing companies and reasons in use by active staff, and the contractor chain of every
 * expediente, used or not: short name (or name) of each supplier, by supplier id, joined with «|».
 */
export async function opcionesEstado(db: Kysely<Database>): Promise<OpcionesEstado | undefined> {
  const { rows } = await sql<OpcionesEstado>`SELECT
    ${distintos(
      sql`s.nombre`,
      "s.idsuministrador",
      sql`hpst_legacy.tbusuarios u
        JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = u.idempresahps
        WHERE lower(s.tramitadorahps) = 'sí'`,
    )} AS empresatramitadora,
    ${distintos(sql`motivo_hps`, "id", sql`hpst_legacy.tbusuarios`)} AS motivo,
    ${distintos(
      sql`string_agg(coalesce(nullif(s.nemotecnico, ''), nullif(s.nombre, '')), '|'
        ORDER BY es.idsuministrador)`,
      "es.idexpediente",
      sql`expedientes_legacy.tbexpedientessuministradores es
        JOIN expedientes_legacy.tbsuministradores s USING (idsuministrador)
        GROUP BY es.idexpediente`,
    )} AS cadenacontratistas`.execute(db);
  return rows[0];
}
