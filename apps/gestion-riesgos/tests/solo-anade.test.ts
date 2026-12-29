import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
 * Migrations are strictly additive: never drop, rename, delete, truncate, or alter column types.
 * `BEFORE TRUNCATE` is only allowed in a trigger definition that prevents truncation.
 */
const PROHIBIDO =
  /\bdrop\b|(?<!\bbefore )\btruncate\b|\bdelete\s+from\b|\brename\b|\balter\s+(?:column\s+)?\S+\s+(?:set\s+data\s+)?type\b/i;

/** Captures every SQL statement emitted by a migration without connecting to PostgreSQL. */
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
    // Web migrations run against the shared PostgreSQL and must never touch `*_legacy`.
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

it("un disparador que impide vaciar no se confunde con vaciar", () => {
  const disparador =
    "CREATE TRIGGER a BEFORE TRUNCATE ON b FOR EACH STATEMENT EXECUTE FUNCTION c()";
  expect(disparador).not.toMatch(PROHIBIDO);
  expect(`${disparador}; TRUNCATE b`).toMatch(PROHIBIDO);
});

/** Detects UPDATE, DELETE, MERGE, or TRUNCATE against `gestionriesgos.auditoria`. */
const CAMBIA_AUDITORIA =
  /(?:updateTable|deleteFrom|mergeInto|\bupdate|\bdelete\s+from|\btruncate(?:\s+table)?|\bmerge\s+into)[\s("'`]+(?:only\s+)?["']?(?:gestionriesgos["']?\.["']?)?auditoria\b/i;

it("el servidor solo añade filas a la auditoría: ningún fichero las cambia ni las borra", () => {
  const raiz = join(import.meta.dirname, "..", "src", "server");
  const ficheros = readdirSync(raiz, { recursive: true, encoding: "utf8" }).filter((f) =>
    f.endsWith(".ts"),
  );
  expect(ficheros).toContain("control-suplantacion.ts");
  expect(
    ficheros.filter((f) => CAMBIA_AUDITORIA.test(readFileSync(join(raiz, f), "utf8"))),
  ).toEqual([]);
});

it.each([
  'db.updateTable("gestionriesgos.auditoria")',
  'db\n  .deleteFrom("gestionriesgos.auditoria")',
  'db.withSchema("gestionriesgos").deleteFrom("auditoria")',
  "UPDATE gestionriesgos.auditoria SET ruta = 'x'",
  'delete from "gestionriesgos"."auditoria"',
  "TRUNCATE TABLE gestionriesgos.auditoria",
])("la prueba reconoce el cambio «%s»", (texto) => {
  expect(texto).toMatch(CAMBIA_AUDITORIA);
});
