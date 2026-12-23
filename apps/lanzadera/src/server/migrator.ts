import { readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Kysely } from "kysely";
import {
  type Migration,
  type MigrationProvider,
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

/** Aplica las migraciones pendientes; la tabla de control también vive en el esquema de la app. */
export async function migrateToLatest<T>(db: Kysely<T>) {
  return new Migrator({ db, migrationTableSchema: SCHEMA, provider }).migrateToLatest();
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
