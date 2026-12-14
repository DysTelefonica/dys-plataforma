import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { LegacyTables } from "./legacy-types.js";

export type Database = LegacyTables;

export function createDb(databaseUrl: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: databaseUrl }) }),
  });
}
