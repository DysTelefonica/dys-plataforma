import { createLogger } from "@dys/registro";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { MigracionRechazada, migrarReplica, migrarWeb } from "./migrator.js";

/*
 * By default applies only the `seguridad` web schema migrations (safe for the shared PostgreSQL).
 * With `--replica` also creates `*_legacy` schemas: disposable databases only; refuses on shared DB.
 */
const logger = createLogger({
  serviceName: "seguridad-web",
  environment: process.env.NODE_ENV === "production" ? "pro" : (process.env.NODE_ENV ?? "dev"),
  version: process.env.APP_COMMIT,
});
const db = createDb(loadDatabaseUrl(), logger);
const migrar = process.argv.includes("--replica") ? migrarReplica : migrarWeb;
const { error, results } = await migrar(db);
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
await db.destroy();
if (error) {
  logger.fatal(
    "db.migrate",
    error instanceof MigracionRechazada ? error.message : "Database migration failed",
    error,
  );
  process.exit(1);
}
