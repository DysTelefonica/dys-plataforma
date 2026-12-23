import { type Kysely, sql } from "kysely";

/**
 * Réplica de la secuencia del ordinal de miembro (`TbExpedientes.OrdinalE2E`) que SANEAMIENTO creó en
 * el ensayo: es la identidad de `tbreservaordinale2eexpediente`, de modo que el Access y la web
 * comparten contador y ya no calculan `MAX(OrdinalE2E)+1` cada uno por su lado (issue #42,
 * odd/tasks/e2e-exportador.md L28):
 *
 *   expedientes_legacy.tbexpedientes_ordinale2e_seq
 *
 * La web solo llama a `nextval` sobre ella (Enlazar y el aviso de cambio); no crea las tablas de
 * reserva (`tbreserva*`). La secuencia queda por encima del máximo actual del ordinal (vacía, el
 * primer valor es 1). Solo construye bases desechables (cadena de la réplica); la web nunca ejecuta
 * DDL sobre `*_legacy` en el PostgreSQL común.
 */
const SECUENCIA = "expedientes_legacy.tbexpedientes_ordinale2e_seq";

export async function up(db: Kysely<unknown>): Promise<void> {
  // Solo si la crea esta migración (nunca se mueve una secuencia que ya existe y lleva su valor):
  // vacía, el siguiente valor es 1; con ordinales, el máximo más uno.
  await sql
    .raw(
      `DO $$ BEGIN
         IF to_regclass('${SECUENCIA}') IS NULL THEN
           CREATE SEQUENCE ${SECUENCIA};
           PERFORM setval('${SECUENCIA}', coalesce(max(ordinale2e), 1), max(ordinale2e) IS NOT NULL)
           FROM expedientes_legacy.tbexpedientes;
         END IF;
       END $$`,
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Como en 0002, 0007, 0012 y 0013: solo para desarrollo y tests.
  if (process.env.NODE_ENV !== "test" && process.env.ALLOW_LEGACY_DOWN !== "1") {
    throw new Error(
      "Rollback de expedientes_legacy rechazado: solo en tests o con ALLOW_LEGACY_DOWN=1.",
    );
  }
  await sql.raw(`DROP SEQUENCE IF EXISTS ${SECUENCIA}`).execute(db);
}
