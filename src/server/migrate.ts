import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { migrateToLatest } from "./migrator.js";

const db = createDb(loadDatabaseUrl());
const { error, results } = await migrateToLatest(db);
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
await db.destroy();
if (error) {
  console.error("migration failed", error);
  process.exit(1);
}
