import type { StructuredLogger } from "@dys/registro";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** Tables queried by the server; additional legacy tables are declared as queries are added. */
export type Database = {
  "seguridad.auditoria": {
    momento: Date;
    actor_id: number;
    sujeto_id: number;
    modo: "ver" | "actuar";
    metodo: string;
    ruta: string;
    correlacion: string;
  };
};

/** How long a write waits for each lock before giving up. */
export const ESPERA_MAXIMA = "3s";
/** Lock wait that ran out, and deadlock: the transaction is rolled back and can be tried again. */
export const sinBloqueo = (error: unknown): boolean =>
  ["55P03", "40P01"].includes((error as { code?: string } | null)?.code ?? "");

/** The server uses `Database`; migrations that create schemas and tables use `unknown`. */
export function createDb<T = unknown>(databaseUrl: string, logger: StructuredLogger): Kysely<T> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    // 57P01: server closed an idle connection during shutdown; not an application error.
    if ((err as { code?: string }).code === "57P01") return;
    logger.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
      category: "dependency",
      dependency: { type: "database", target: "postgresql", operation: "pool" },
    });
  });
  // The pool only listens to idle connections: without this, losing one in use would bring the process down. Its pending
  // query fails by itself.
  pool.on("connect", (client) => {
    client.on("error", (err) => {
      const code = (err as { code?: string }).code;
      if (code === "57P01") return;
      logger.warn("dependency.connection_closed", "PostgreSQL closed a connection in use", {
        category: "dependency",
        dependency: { type: "database", target: "postgresql", operation: "connection" },
        details: { code },
      });
    });
  });
  return new Kysely<T>({ dialect: new PostgresDialect({ pool }) });
}
