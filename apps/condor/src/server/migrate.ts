import { createLogger } from "@dys/registro";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { migrarWeb } from "./migrator.js";

/** Applies the `condor` schema migrations; safe for the shared PostgreSQL. */
const logger = createLogger({
  serviceName: "condor-web",
  environment: process.env.NODE_ENV === "production" ? "pro" : (process.env.NODE_ENV ?? "dev"),
  version: process.env.APP_COMMIT,
});
const db = createDb(loadDatabaseUrl(), logger);
const { error, results } = await migrarWeb(db);
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
await db.destroy();
if (error) {
  logger.fatal("db.migrate", "Database migration failed", error);
  process.exit(1);
}
