import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "kysely";
import { expect, it } from "vitest";
import { crearBd } from "./pg.js";

/** La forma de `noconformidades_legacy` según el DDL certificado; no sale de la base migrada. */
const CERTIFICADO = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "fixtures", "esquema-legacy.json"), "utf8"),
);

/** Lee del catálogo de PostgreSQL cada tabla con la misma forma que la referencia. */
const FORMA = sql<{ tabla: string; forma: unknown }>`
  SELECT t.relname AS tabla, json_build_object(
    'columnas', (
      SELECT json_agg(json_build_object(
        'nombre', a.attname,
        'tipo', format_type(a.atttypid, a.atttypmod),
        'nulo', NOT a.attnotnull,
        'defecto', pg_get_expr(d.adbin, d.adrelid),
        'identidad', CASE a.attidentity WHEN 'd' THEN 'BY DEFAULT' WHEN 'a' THEN 'ALWAYS' END
      ) ORDER BY a.attnum)
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped),
    'restricciones', (
      SELECT coalesce(json_object_agg(k.conname, pg_get_constraintdef(k.oid)), '{}')
      FROM pg_constraint k WHERE k.conrelid = t.oid),
    'indices', (
      SELECT coalesce(json_object_agg(c.relname, pg_get_indexdef(i.indexrelid)), '{}')
      FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
      WHERE i.indrelid = t.oid AND NOT i.indisprimary)
  ) AS forma
  FROM pg_class t
  WHERE t.relnamespace = 'noconformidades_legacy'::regnamespace AND t.relkind IN ('r', 'p')`;

it("la réplica crea exactamente las tablas del DDL certificado", async () => {
  const bd = await crearBd(true);
  try {
    const { rows } = await FORMA.execute(bd.db);
    expect(Object.fromEntries(rows.map((r) => [r.tabla, r.forma]))).toEqual(CERTIFICADO);
  } finally {
    await bd.cerrar();
  }
});
