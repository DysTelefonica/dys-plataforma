import { createLogger } from "@dys/registro";
import { loadDatabaseUrl } from "./config.js";
import { createDb } from "./db.js";
import { MigracionRechazada } from "./migrator.js";
import { sembrar } from "./seed-datos.js";
import { ListaNoValida, leerReparto } from "./seed-personas.js";

/** Current calendar date in Europe/Madrid as YYYY-MM-DD. */
const hoyEnMadrid = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format();

/**
 * Seeds synthetic data into a disposable database created with `db:migrate:replica`.
 * Refuses shared or non-replica databases. Supports `--personas <file>` for test rosters.
 */
const logger = createLogger({
  serviceName: "gestion-riesgos-web",
  environment: process.env.NODE_ENV === "production" ? "pro" : (process.env.NODE_ENV ?? "dev"),
  version: process.env.APP_COMMIT,
});
const db = createDb(loadDatabaseUrl(), logger);
try {
  await sembrar(db, hoyEnMadrid(), leerReparto(process.argv));
  console.log("Semilla inventada lista.");
} catch (error) {
  logger.fatal(
    "db.seed",
    error instanceof MigracionRechazada || error instanceof ListaNoValida
      ? error.message
      : "Database seed failed",
    error,
  );
  process.exitCode = 1;
} finally {
  await db.destroy();
}
