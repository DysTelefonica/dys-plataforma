import type { StructuredLogger } from "@dys/registro";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** Tables written by the server. */
export type Database = {
  "condor.auditoria": {
    momento: Date;
    actor_id: number;
    sujeto_id: number;
    modo: "ver" | "actuar";
    metodo: string;
    ruta: string;
    correlacion: string;
  };
};

/**
 * Pool-backed Kysely client that logs idle connection errors instead of crashing the process.
 * The server uses `Database`; migrations that create schemas and tables use `unknown`.
 */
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
  // The pool only handles idle connections: without this, losing one in use would end the server. Whatever was using
  // it fails on its own.
  pool.on("connect", (client) => {
    client.on("error", (err) => {
      const { code } = err as { code?: string };
      if (code === "57P01") return;
      logger.warn("dependency.connection_closed", "PostgreSQL connection lost", {
        category: "dependency",
        dependency: { type: "database", target: "postgresql", operation: "connection" },
        details: { code },
      });
    });
  });
  return new Kysely<T>({ dialect: new PostgresDialect({ pool }) });
}
