import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { LegacyTables, ReplicaLegacyTables } from "./legacy-types.js";
import type { WebTables } from "./web-types.js";

export type Database = LegacyTables & ReplicaLegacyTables & WebTables;

export function createDb(databaseUrl: string): Kysely<Database> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    if ((err as { code?: string }).code === "57P01") return;
    console.error("Error inesperado en una conexión inactiva de PostgreSQL:", err);
  });
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
  });
}
