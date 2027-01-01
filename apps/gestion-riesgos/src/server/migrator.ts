import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Kysely, sql } from "kysely";
import { FileMigrationProvider, type MigrationResultSet, Migrator } from "kysely/migration";

/*
 * Two migration chains, each with its own tracking table inside `gestionriesgos`:
 *  - `migrations/web/`: own additive schema. Only chain executed against the shared PostgreSQL.
 *  - `migrations/replica/`: reproduces `*_legacy` schemas exclusively for disposable databases.
 */
const REGISTROS = { web: "kysely_migration", replica: "kysely_migration_replica" };
type Cadena = keyof typeof REGISTROS;

/** Replica schemas and the migration responsible for creating each one's tables. */
const OTRAS_APLICACIONES = "0002_otras_aplicaciones_legacy";
const CREADO_POR = {
  gestion_riesgos_legacy: "0001_gestion_riesgos_legacy",
  agedo20_legacy: OTRAS_APLICACIONES,
  agedys_legacy: OTRAS_APLICACIONES,
  control_cambios_legacy: OTRAS_APLICACIONES,
  correos_legacy: OTRAS_APLICACIONES,
  expedientes_legacy: OTRAS_APLICACIONES,
  lanzadera_legacy: OTRAS_APLICACIONES,
  noconformidades_legacy: OTRAS_APLICACIONES,
};

/** Database setting marking the shared PostgreSQL: `ALTER DATABASE … SET gestionriesgos.base_comun = 'on'`. */
export const MARCA_BASE_COMUN = "gestionriesgos.base_comun";

/**
 * Raised when the app refuses to migrate or seed a target database. Contains no data;
 * `migrate.ts` and `seed.ts` surface only this message.
 */
export class MigracionRechazada extends Error {}

export const proveedor = (cadena: Cadena) =>
  new FileMigrationProvider({
    fs,
    path,
    migrationFolder: path.join(import.meta.dirname, "migrations", cadena),
    // Windows absolute paths (C:\...) must be converted to file:// URLs for dynamic import().
    import: (ruta) => import(pathToFileURL(ruta).href),
  });

const crearMigrator = (db: Kysely<unknown>, cadena: Cadena) =>
  new Migrator({
    db,
    provider: proveedor(cadena),
    migrationTableSchema: "gestionriesgos",
    migrationTableName: REGISTROS[cadena],
  });

/** Step-by-step migrator for the additive web chain (used by solo-anade verification). */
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
  const registro = `gestionriesgos.${REGISTROS.replica}`;
  const { rows } = await sql<{ existe: boolean }>`
    SELECT to_regclass(${registro}) IS NOT NULL AS existe`.execute(db);
  if (!rows[0]?.existe) return [];
  const aplicadas = await sql<{ name: string }>`SELECT name FROM ${sql.table(registro)}`.execute(
    db,
  );
  return aplicadas.rows.map((r) => r.name);
}

/** Fail-closed read-only guard: rejects shared DBs or legacy schemas with foreign tables. */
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

/** Read-only guard for seeding: requires every replica migration to be recorded as applied. */
export async function exigirReplica(db: Kysely<unknown>): Promise<void> {
  await rechazarBaseComun(db);
  const aplicadas = await replicaAplicada(db);
  const necesarias = Object.keys(await proveedor("replica").getMigrations());
  if (!necesarias.every((migracion) => aplicadas.includes(migracion))) {
    throw new MigracionRechazada(
      "En esta base no consta que la réplica haya creado las tablas legacy: la semilla solo sirve para bases desechables y no se ejecuta aquí.",
    );
  }
}

/** Own additive schema only; never touches `*_legacy`. */
export const migrarWeb = (db: Kysely<unknown>) => migrar(db, "web");

/** Replica plus own schema, for disposable databases only. Returns `{ error }` like Kysely. */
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
