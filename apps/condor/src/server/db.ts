import type { StructuredLogger } from "@dys/registro";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** Pool-backed Kysely client that logs idle connection errors instead of crashing the process. */
export function createDb(databaseUrl: string, logger: StructuredLogger): Kysely<unknown> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    // 57P01: server closed an idle connection during shutdown; not an application error.
    if ((err as { code?: string }).code === "57P01") return;
    logger.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
      category: "dependency",
      dependency: { type: "database", target: "postgresql", operation: "pool" },
    });
  });
  return new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
}
