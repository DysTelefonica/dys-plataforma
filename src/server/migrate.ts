import { promises as fs } from "node:fs";
import path from "node:path";
import { FileMigrationProvider, Migrator } from "kysely/migration";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";

const db = createDb(loadConfig().databaseUrl);
const migrator = new Migrator({
  db,
  provider: new FileMigrationProvider({
    fs,
    path,
    migrationFolder: path.join(import.meta.dirname, "migrations"),
  }),
});

const { error, results } = await migrator.migrateToLatest();
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
await db.destroy();
if (error) {
  console.error("migration failed", error);
  process.exit(1);
}
