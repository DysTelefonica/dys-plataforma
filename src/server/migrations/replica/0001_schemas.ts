import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE SCHEMA IF NOT EXISTS expedientes_legacy`.execute(db);
  await sql`CREATE SCHEMA IF NOT EXISTS expedientes`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP SCHEMA IF EXISTS expedientes`.execute(db);
  await sql`DROP SCHEMA IF EXISTS expedientes_legacy`.execute(db);
}
