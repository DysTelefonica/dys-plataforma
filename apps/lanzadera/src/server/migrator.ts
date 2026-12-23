import { readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Kysely } from "kysely";
import { type Migration, type MigrationProvider, Migrator } from "kysely/migration";
import { SCHEMA } from "./db.js";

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
