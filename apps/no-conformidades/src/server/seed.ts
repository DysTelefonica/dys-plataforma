import { createLogger } from "@dys/registro";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { hoyEnMadrid } from "./fechas.js";
import { MigracionRechazada } from "./migrator.js";
import { sembrar } from "./seed-datos.js";

/** Siembra datos inventados en una base desechable creada con `db:migrate:replica`; en cualquier otra se niega. */
const logger = createLogger({
  serviceName: "no-conformidades-web",
  environment: process.env.NODE_ENV === "production" ? "pro" : (process.env.NODE_ENV ?? "dev"),
  version: process.env.APP_COMMIT,
});
const db = createDb(loadDatabaseUrl(), logger);
try {
  await sembrar(db, hoyEnMadrid());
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
