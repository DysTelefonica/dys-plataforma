import { loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { crearMigrator } from "./migrator.js";

const db = createDb(loadConfig().databaseUrl);

const { error, results } = await crearMigrator(db).migrateToLatest();
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
await db.destroy();
if (error) {
  console.error("migration failed", error);
  process.exit(1);
}
