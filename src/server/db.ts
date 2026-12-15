import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { LegacyTables, ReplicaLegacyTables } from "./legacy-types.js";
import type { WebTables } from "./web-types.js";

export type Database = LegacyTables & ReplicaLegacyTables & WebTables;

export function createDb(databaseUrl: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: databaseUrl }) }),
  });
}
