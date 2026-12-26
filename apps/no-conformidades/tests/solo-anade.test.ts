import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from "kysely";
import { expect, it } from "vitest";
import { proveedor } from "../src/server/migrator.js";

/*
 * Las migraciones solo añaden: nunca borran ni cambian de tipo. Si esta prueba falla, no se cambia la prueba: se cambia
 * la migración. Sustituir una restricción (DROP CONSTRAINT) también falla, aunque la nueva sea más amplia: se decide caso
 * por caso con SANEAMIENTO.
 */
const PROHIBIDO =
  /\bdrop\b|\btruncate\b|\bdelete\s+from\b|\brename\b|\balter\s+(?:column\s+)?\S+\s+(?:set\s+data\s+)?type\b/i;

/** Las sentencias que ejecuta una migración, sin base de datos: se anotan en vez de enviarse. */
async function sentenciasDe(migrar: (db: Kysely<unknown>) => Promise<void>): Promise<string[]> {
  const sentencias: string[] = [];
  const db = new Kysely<unknown>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (k) => new PostgresIntrospector(k),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
    log: ({ query }) => {
      sentencias.push(query.sql);
    },
  });
  await migrar(db);
  return sentencias;
}

it.each(["web", "replica"] as const)("las migraciones de %s solo añaden", async (cadena) => {
  const migraciones = Object.entries(await proveedor(cadena).getMigrations());
  expect(migraciones.length).toBeGreaterThan(0);
  for (const [nombre, { up, down }] of migraciones) {
    const sentencias = await sentenciasDe(up);
    expect(sentencias.length, nombre).toBeGreaterThan(0);
    expect(
      sentencias.filter((s) => PROHIBIDO.test(s)),
      nombre,
    ).toEqual([]);
    expect(down, `${nombre} no se deshace`).toBeUndefined();
    // La cadena web corre en el PostgreSQL común: ahí `*_legacy` no es suyo.
    if (cadena === "web") expect(sentencias.filter((s) => s.includes("_legacy"))).toEqual([]);
  }
});

it.each([
  "DROP TABLE a",
  "ALTER TABLE a DROP COLUMN b",
  "ALTER TABLE a DROP CONSTRAINT b, ADD CONSTRAINT b CHECK (c IN (1, 2, 3))",
  "TRUNCATE a",
  "delete from a",
  "ALTER TABLE a RENAME TO b",
  "ALTER TABLE a ALTER COLUMN b TYPE text",
  'alter table "a" alter column "b" set data type text',
])("la prueba reconoce «%s»", (sentencia) => {
  expect(sentencia).toMatch(PROHIBIDO);
});
