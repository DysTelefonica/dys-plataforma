import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Kysely, sql } from "kysely";
import { FileMigrationProvider, type MigrationResultSet, Migrator } from "kysely/migration";

/*
 * Two migration chains, each with its own tracking table inside the `condor` schema:
 *  - `migrations/web/`: application-owned schema. The only chain that runs on the shared PostgreSQL.
 *  - `migrations/replica/`: reproduces `*_legacy` schemas and only builds disposable databases.
 */
const REGISTROS = { web: "kysely_migration", replica: "kysely_migration_replica" };
type Cadena = keyof typeof REGISTROS;

/** Replica schemas and the migration that creates each one's tables. */
const CREADO_POR = {
  condor_legacy: "0001_condor_legacy",
  expedientes_legacy: "0002_expedientes_legacy",
  lanzadera_legacy: "0003_lanzadera_legacy",
  noconformidades_legacy: "0004_noconformidades_legacy",
  correos_legacy: "0005_correos_legacy",
};

/** Database setting marking the shared PostgreSQL: `ALTER DATABASE ... SET condor.base_comun = 'on'`. */
const MARCA_BASE_COMUN = "condor.base_comun";

/**
 * Raised when the application refuses to migrate or seed a database. Its message is fixed and
 * contains no data: it is the only error text surfaced by `migrate.ts` and `seed.ts`.
 */
export class MigracionRechazada extends Error {}

export const proveedor = (cadena: Cadena) =>
  new FileMigrationProvider({
    fs,
    path,
    migrationFolder: path.join(import.meta.dirname, "migrations", cadena),
    // Windows absolute paths (C:\...) are not valid URLs for dynamic import().
    import: (ruta) => import(pathToFileURL(ruta).href),
  });

const crearMigrator = (db: Kysely<unknown>, cadena: Cadena) =>
  new Migrator({
    db,
    provider: proveedor(cadena),
    migrationTableSchema: "condor",
    migrationTableName: REGISTROS[cadena],
  });

/** Migrator for the web chain, used by migration tests that step one migration at a time. */
export const crearMigratorWeb = (db: Kysely<unknown>) => crearMigrator(db, "web");

const migrar = (db: Kysely<unknown>, cadena: Cadena): Promise<MigrationResultSet> =>
  crearMigrator(db, cadena).migrateToLatest();

async function rechazarBaseComun(db: Kysely<unknown>): Promise<void> {
  const marca = await sql<{ valor: string | null }>`
    SELECT current_setting(${MARCA_BASE_COMUN}, true) AS valor`.execute(db);
  if (marca.rows[0]?.valor === "on") {
    throw new MigracionRechazada(
      `La base lleva la marca de base común (${MARCA_BASE_COMUN}): la réplica y la semilla solo sirven para bases desechables y no se ejecutan aquí.`,
    );
  }
}

/** Replica migrations recorded as applied; empty if the tracking table does not exist. */
async function replicaAplicada(db: Kysely<unknown>): Promise<string[]> {
  const registro = `condor.${REGISTROS.replica}`;
  const { rows } = await sql<{ existe: boolean }>`
    SELECT to_regclass(${registro}) IS NOT NULL AS existe`.execute(db);
  if (!rows[0]?.existe) return [];
  const aplicadas = await sql<{ name: string }>`SELECT name FROM ${sql.table(registro)}`.execute(
    db,
  );
  return aplicadas.rows.map((r) => r.name);
}

/** Fail-closed, read-only check: rejects shared databases or schemas with pre-existing foreign tables. */
async function exigirBaseDesechable(db: Kysely<unknown>): Promise<void> {
  await rechazarBaseComun(db);
  const aplicadas = await replicaAplicada(db);
  const { rows } = await sql<{ esquema: string }>`
    SELECT DISTINCT s.nspname AS esquema FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p')`.execute(db);
  const conTablas = new Set(rows.map((r) => r.esquema));
  for (const [esquema, migracion] of Object.entries(CREADO_POR)) {
    if (conTablas.has(esquema) && !aplicadas.includes(migracion)) {
      throw new MigracionRechazada(
        `El esquema ${esquema} ya contiene tablas que la réplica no ha creado: solo construye bases desechables y no se ejecuta aquí.`,
      );
    }
  }
}

/** Guard for seeding: verifies the database is not shared and that the replica created all legacy schemas. */
export async function exigirReplica(db: Kysely<unknown>): Promise<void> {
  await rechazarBaseComun(db);
  const aplicadas = await replicaAplicada(db);
  if (!Object.values(CREADO_POR).every((migracion) => aplicadas.includes(migracion))) {
    throw new MigracionRechazada(
      "En esta base no consta que la réplica haya creado las tablas legacy: la semilla solo sirve para bases desechables y no se ejecuta aquí.",
    );
  }
}

/** Runs only the application-owned schema migrations; never touches `*_legacy`. */
export const migrarWeb = (db: Kysely<unknown>) => migrar(db, "web");

/** Runs the replica chain and then the web chain for disposable databases. Returns `{ error }` like Kysely. */
export async function migrarReplica(db: Kysely<unknown>): Promise<MigrationResultSet> {
  try {
    await exigirBaseDesechable(db);
  } catch (error) {
    return { error };
  }
  const replica = await migrar(db, "replica");
  if (replica.error) return replica;
  const web = await migrarWeb(db);
  return { ...web, results: [...(replica.results ?? []), ...(web.results ?? [])] };
}
