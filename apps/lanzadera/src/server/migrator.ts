import { readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Kysely, sql } from "kysely";
import {
  DEFAULT_MIGRATION_TABLE,
  type Migration,
  type MigrationProvider,
  type MigrationResult,
  type MigrationResultSet,
  Migrator,
} from "kysely/migration";
import { SCHEMA } from "./db.js";
import { comprobarReplica, crearReplica } from "./replica.js";

const folder = path.join(import.meta.dirname, "migrations");

// Como FileMigrationProvider, pero importando por URL: en Windows una ruta absoluta no es importable.
const provider: MigrationProvider = {
  async getMigrations() {
    const migrations: Record<string, Migration> = {};
    for (const file of await readdir(folder)) {
      if (!/\.(ts|js)$/.test(file) || file.endsWith(".d.ts")) continue;
      const module = await import(pathToFileURL(path.join(folder, file)).href);
      migrations[file.replace(/\.(ts|js)$/, "")] = module;
    }
    return migrations;
  },
};

/**
 * Aplica las migraciones pendientes, cada una en su propia transacción: si una falla, las anteriores quedan aplicadas y
 * al repetir se sigue por ella. Cada `migrateUp()` toma el bloqueo de Kysely y vuelve a leer la tabla de control, así que
 * dos ejecuciones a la vez se reparten las pendientes. Esa tabla también vive en el esquema de la app.
 */
export async function migrateToLatest<T>(
  db: Kysely<T>,
  migraciones = provider,
): Promise<MigrationResultSet> {
  const migrator = new Migrator({ db, migrationTableSchema: SCHEMA, provider: migraciones });
  const results: MigrationResult[] = [];
  for (;;) {
    const paso = await migrator.migrateUp();
    results.push(...(paso.results ?? []));
    if (paso.error) {
      const fallida = paso.results?.[0]?.migrationName;
      if (fallida === undefined) return { error: paso.error, results };
      // Las siguientes ni se intentan, y el resultado lo dice.
      const siguientes = Object.keys(await migraciones.getMigrations())
        .sort()
        .filter((m) => m > fallida);
      for (const migrationName of siguientes) {
        results.push({ migrationName, direction: "Up", status: "NotExecuted" });
      }
      return { error: paso.error, results };
    }
    if (!paso.results?.length) return { results };
  }
}

/**
 * Compara las migraciones de esta versión con las aplicadas en la base, con un solo SELECT sobre la tabla de control.
 * `Migrator.getMigrations()` tampoco escribe, pero da por no aplicadas todas si la tabla no existe y no dice cuáles
 * tiene la base que esta versión no conoce.
 */
export async function compararMigraciones<T>(
  db: Kysely<T>,
): Promise<{ faltan: string[]; desconocidas: string[] }> {
  const { rows } = await sql<{ name: string }>`
    SELECT name FROM ${sql.table(`${SCHEMA}.${DEFAULT_MIGRATION_TABLE}`)} ORDER BY name`.execute(
    db,
  );
  const aplicadas = rows.map((r) => r.name);
  const propias = Object.keys(await provider.getMigrations()).sort();
  return {
    faltan: propias.filter((m) => !aplicadas.includes(m)),
    desconocidas: aplicadas.filter((m) => !propias.includes(m)),
  };
}

/**
 * Migraciones de la web y, solo con `replica` (MIGRAR_REPLICA=1, bases desechables), la réplica de
 * `lanzadera_legacy`. La comprobación de la réplica va antes de nada: si se niega, no se toca la base.
 */
export async function migrar<T>(
  db: Kysely<T>,
  { replica }: { replica: boolean },
): Promise<MigrationResultSet> {
  if (replica) {
    const error = await comprobarReplica(db);
    if (error) return { error };
  }
  const resultado = await migrateToLatest(db);
  if (resultado.error || !replica) return resultado;
  try {
    await crearReplica(db);
  } catch (error) {
    return { ...resultado, error };
  }
  return resultado;
}
