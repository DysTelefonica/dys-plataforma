import { createLogger } from "@dys/registro";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { MigracionRechazada } from "./migrator.js";
import { sembrar } from "./seed-datos.js";

/** Seeds synthetic data into a disposable database created with `db:migrate:replica`; refuses elsewhere. */
const logger = createLogger({
  serviceName: "seguridad-web",
  environment: process.env.NODE_ENV === "production" ? "pro" : (process.env.NODE_ENV ?? "dev"),
  version: process.env.APP_COMMIT,
});
const db = createDb(loadDatabaseUrl(), logger);
try {
  await sembrar(db);
  console.log("Semilla inventada lista.");
} catch (error) {
  logger.fatal(
    "db.seed",
    error instanceof MigracionRechazada ? error.message : "Database seed failed",
    error,
  );
  process.exitCode = 1;
} finally {
  await db.destroy();
}
