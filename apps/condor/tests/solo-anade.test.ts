import { createHash } from "node:crypto";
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
 * Migrations are append-only: they never drop, truncate, rename, or alter column types.
 * `BEFORE TRUNCATE` is only allowed in trigger definitions that block TRUNCATE.
 */
const PROHIBIDO =
  /\bdrop\b|(?<!\bbefore )\btruncate\b|\bdelete\s+from\b|\brename\b|\balter\s+(?:column\s+)?\S+\s+(?:set\s+data\s+)?type\b/i;

/** Captures SQL statements, with their bound values, executed by a migration without needing a live database. */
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
      const valores = query.parameters.length ? ` -- ${JSON.stringify(query.parameters)}` : "";
      sentencias.push(query.sql + valores);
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
    // The web chain runs on the shared PostgreSQL: it must never touch `*_legacy`.
    if (cadena === "web") expect(sentencias.filter((s) => s.includes("_legacy"))).toEqual([]);
  }
});

/** SHA-256 of the SQL of each web migration. Add an entry with every new migration; never change one. */
const HUELLAS_WEB: Record<string, string> = {
  "0001_esquema": "25d273322bb385b8606fb8cdfc914d6766240d7a04cb31a69c83861936e26ab3",
  "0002_auditoria": "3b9beb442928a622a86f66e71e905fb49792c0105e99a566a82838e6914fbec3",
};

it("las migraciones web ya aplicadas no se editan", async () => {
  const migraciones = Object.entries(await proveedor("web").getMigrations());
  const huellas: Record<string, string> = {};
  for (const [nombre, { up }] of migraciones) {
    const sentencias = JSON.stringify(await sentenciasDe(up));
    huellas[nombre] = createHash("sha256").update(sentencias).digest("hex");
  }
  expect(
    huellas,
    "Una migración ya aplicada no se edita: añada una nueva, con su huella en HUELLAS_WEB.",
  ).toEqual(HUELLAS_WEB);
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
