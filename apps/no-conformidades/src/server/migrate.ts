import { createLogger } from "@dys/registro";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { MigracionRechazada, migrarReplica, migrarWeb } from "./migrator.js";

/*
 * Por defecto aplica solo las migraciones del esquema propio `noconformidades` (lo que corre en el PostgreSQL común).
 * Con `--replica` crea además `noconformidades_legacy`: solo para bases desechables; se niega en una base común.
 */
const logger = createLogger({
  serviceName: "no-conformidades-web",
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
