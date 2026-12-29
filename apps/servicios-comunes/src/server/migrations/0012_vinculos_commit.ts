import { type Kysely, sql } from "kysely";

/*
 * Registro del commit de unión y de la fecha de unión en los vínculos de tipo PR. Solo se añade: dos columnas que
 * admiten vacío y dos comprobaciones que las reservan a `tipo = 'pr'` (y formato hexadecimal de 7 a 40 caracteres para
 * el commit). En las filas existentes quedan vacías.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE desarrollo.vinculos ADD COLUMN commit text`.execute(db);
  await sql`ALTER TABLE desarrollo.vinculos ADD COLUMN fecha_union timestamptz`.execute(db);
  await sql`
    ALTER TABLE desarrollo.vinculos
      ADD CONSTRAINT vinculos_commit_pr
      CHECK (commit IS NULL OR (tipo = 'pr' AND commit ~ '^[0-9a-f]{7,40}$'))`.execute(db);
  await sql`
    ALTER TABLE desarrollo.vinculos
      ADD CONSTRAINT vinculos_fecha_union_pr
      CHECK (fecha_union IS NULL OR tipo = 'pr')`.execute(db);
}

/** Solo para desarrollo y pruebas: quita las comprobaciones y las dos columnas. */
export async function down(db: Kysely<unknown>): Promise<void> {
  if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("down solo se admite en development y test");
  }
  await sql`ALTER TABLE desarrollo.vinculos DROP CONSTRAINT vinculos_fecha_union_pr`.execute(db);
  await sql`ALTER TABLE desarrollo.vinculos DROP CONSTRAINT vinculos_commit_pr`.execute(db);
  await sql`ALTER TABLE desarrollo.vinculos DROP COLUMN fecha_union`.execute(db);
  await sql`ALTER TABLE desarrollo.vinculos DROP COLUMN commit`.execute(db);
}
