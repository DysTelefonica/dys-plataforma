import { type Kysely, sql } from "kysely";

/** El esquema propio de la aplicación; las tablas de migraciones de Kysely viven dentro de él. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE SCHEMA IF NOT EXISTS noconformidades`.execute(db);
}
