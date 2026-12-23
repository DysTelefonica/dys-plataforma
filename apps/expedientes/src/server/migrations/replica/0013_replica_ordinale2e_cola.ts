import { type Kysely, sql } from "kysely";

/**
 * Réplica de la secuencia del ordinal de `TbE2ECola` que SANEAMIENTO creó en el ensayo para que dos
 * escritores (el Access y la web) no calculen `MAX(OrdinalE2E)+1` cada uno por su lado (issue #42,
 * odd/tasks/e2e-exportador.md L15-L16):
 *
 *   tbe2ecola.ordinale2e DEFAULT nextval('expedientes_legacy.tbe2ecola_ordinale2e_seq')
 *
 * La secuencia se deja en el máximo actual del ordinal, de modo que el siguiente valor es el máximo
 * más uno. Solo construye bases desechables (cadena de la réplica); la web nunca ejecuta DDL sobre
 * `*_legacy` en el PostgreSQL común.
 */
const SECUENCIA = "expedientes_legacy.tbe2ecola_ordinale2e_seq";

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql.raw(`CREATE SEQUENCE ${SECUENCIA}`).execute(db);
  // Vacía, el siguiente valor es 1; con filas, el máximo más uno.
  await sql
    .raw(
      `SELECT setval('${SECUENCIA}', coalesce(max(ordinale2e), 1), max(ordinale2e) IS NOT NULL)
       FROM expedientes_legacy.tbe2ecola`,
    )
    .execute(db);
  await sql
    .raw(
      `ALTER TABLE expedientes_legacy.tbe2ecola
       ALTER COLUMN ordinale2e SET DEFAULT nextval('${SECUENCIA}')`,
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Como en 0002, 0007 y 0012: solo para desarrollo y tests; el legacy escribe en esta tabla.
  if (process.env.NODE_ENV !== "test" && process.env.ALLOW_LEGACY_DOWN !== "1") {
    throw new Error(
      "Rollback de expedientes_legacy rechazado: solo en tests o con ALLOW_LEGACY_DOWN=1.",
    );
  }
  await sql
    .raw("ALTER TABLE expedientes_legacy.tbe2ecola ALTER COLUMN ordinale2e DROP DEFAULT")
    .execute(db);
  await sql.raw(`DROP SEQUENCE ${SECUENCIA}`).execute(db);
}
