import { createLogger } from "@dys/registro";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { crearMigrator } from "./migrator.js";

const db = createDb(loadDatabaseUrl());
const { error, results } = await crearMigrator(db).migrateToLatest();
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
await db.destroy();
if (error) {
  createLogger({
    serviceName: "servicios-comunes",
    environment: process.env.NODE_ENV === "production" ? "pro" : (process.env.NODE_ENV ?? "dev"),
    version: process.env.APP_COMMIT,
  }).fatal("db.migrate", "Database migration failed", error);
  process.exit(1);
}
