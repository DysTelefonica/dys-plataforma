import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { LegacyTables, ReplicaLegacyTables } from "./legacy-types.js";
import { createKyselyLogHandler, type StructuredLogger } from "./logging/index.js";
import type { WebTables } from "./web-types.js";

export type Database = LegacyTables & ReplicaLegacyTables & WebTables;

export type CreateDbOptions = {
  logger?: StructuredLogger;
  slowQueryThresholdMs?: number;
};

export function createDb(databaseUrl: string, options: CreateDbOptions = {}): Kysely<Database> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    if ((err as { code?: string }).code === "57P01") return;
    if (options.logger) {
      options.logger.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
        category: "dependency",
        dependency: {
          type: "database",
          target: "postgresql",
          operation: "pool",
        },
      });
      return;
    }
    console.error("Error inesperado en una conexión inactiva de PostgreSQL:", err);
  });
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
    ...(options.logger
      ? { log: createKyselyLogHandler(options.logger, options.slowQueryThresholdMs) }
      : {}),
  });
}
