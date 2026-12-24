import { createLogger } from "@dys/registro";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { migrar } from "./migrator.js";
import { MigracionRechazada } from "./replica.js";

const db = createDb(loadDatabaseUrl());
// La réplica de lanzadera_legacy solo se crea con MIGRAR_REPLICA=1 (bases desechables); si no, no hay DDL sobre *_legacy.
const { error, results } = await migrar(db, { replica: process.env.MIGRAR_REPLICA === "1" });
for (const r of results ?? []) {
  console.log(`${r.status}: ${r.migrationName}`);
}
await db.destroy();
if (error) {
  createLogger({
    serviceName: process.env.SERVICE_NAME || "lanzadera-web",
    environment:
      process.env.SERVICE_ENV ??
      (process.env.NODE_ENV === "production" ? "pro" : (process.env.NODE_ENV ?? "dev")),
    version: process.env.APP_COMMIT,
  }).fatal(
    "db.migrate",
    error instanceof MigracionRechazada ? error.message : "Database migration failed",
    error,
  );
  process.exit(1);
}
