import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

// T3 sustituirá este tipo vacío por las tablas.
// biome-ignore lint/complexity/noBannedTypes: sin tablas hasta T3
export type Database = {};

export function createDb(databaseUrl: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: databaseUrl }) }),
  });
}
