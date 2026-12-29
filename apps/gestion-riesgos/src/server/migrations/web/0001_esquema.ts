import { type Kysely, sql } from "kysely";

/** Application-owned schema; Kysely migration tables live inside it. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE SCHEMA IF NOT EXISTS gestionriesgos`.execute(db);
}
