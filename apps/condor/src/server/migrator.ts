import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Kysely } from "kysely";
import { FileMigrationProvider, type MigrationResultSet, Migrator } from "kysely/migration";

/** Migrator for the application-owned `condor` schema; its tracking tables live inside it. */
export const crearMigratorWeb = (db: Kysely<unknown>) =>
  new Migrator({
    db,
    provider: new FileMigrationProvider({
      fs,
      path,
      migrationFolder: path.join(import.meta.dirname, "migrations", "web"),
      // Windows absolute paths (C:\...) are not valid URLs for dynamic import().
      import: (ruta) => import(pathToFileURL(ruta).href),
    }),
    migrationTableSchema: "condor",
    migrationTableName: "kysely_migration",
  });

/** Runs only the application-owned schema migrations; never touches `*_legacy`. */
export const migrarWeb = (db: Kysely<unknown>): Promise<MigrationResultSet> =>
  crearMigratorWeb(db).migrateToLatest();
