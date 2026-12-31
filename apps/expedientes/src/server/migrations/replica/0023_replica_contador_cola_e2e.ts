import { type Kysely, sql } from "kysely";

/**
 * Réplica del contador único de `TbE2ECola.OrdinalE2E`: el valor por defecto pasa de la secuencia de la
 * 0013 a la identidad de `tbreservaordinale2ecola`, de donde ya toma el número el Access:
 *
 *   tbe2ecola.ordinale2e DEFAULT nextval('expedientes_legacy.tbreservaordinale2ecola_id_seq')
 *
 * La web no crea ni lee la tabla de reserva, así que aquí es una secuencia suelta, como en la 0014. La
 * anterior se conserva: la usa la versión anterior de la web. Solo construye bases desechables (cadena de la
 * réplica); en el PostgreSQL común el cambio lo hace SANEAMIENTO.
 */
const ANTERIOR = "expedientes_legacy.tbe2ecola_ordinale2e_seq";
const NUEVA = "expedientes_legacy.tbreservaordinale2ecola_id_seq";

/**
 * El valor por defecto pasa a salir de `destino`, cuyo siguiente valor queda por encima del máximo de la cola
 * y no baja del siguiente propio ni del de `origen`.
 */
async function cambiarContador(db: Kysely<unknown>, origen: string, destino: string) {
  await sql
    .raw(
      `SELECT setval('${destino}', greatest(
         (SELECT coalesce(max(ordinale2e), 0) + 1 FROM expedientes_legacy.tbe2ecola),
         (SELECT last_value + is_called::int FROM ${origen}),
         (SELECT last_value + is_called::int FROM ${destino})), false)`,
    )
    .execute(db);
  await sql
    .raw(
      `ALTER TABLE expedientes_legacy.tbe2ecola
       ALTER COLUMN ordinale2e SET DEFAULT nextval('${destino}')`,
    )
    .execute(db);
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql.raw(`CREATE SEQUENCE IF NOT EXISTS ${NUEVA}`).execute(db);
  await cambiarContador(db, ANTERIOR, NUEVA);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Como en 0002, 0007, 0012, 0013 y 0014: solo para desarrollo y tests.
  if (process.env.NODE_ENV !== "test" && process.env.ALLOW_LEGACY_DOWN !== "1") {
    throw new Error(
      "Rollback de expedientes_legacy rechazado: solo en tests o con ALLOW_LEGACY_DOWN=1.",
    );
  }
  await cambiarContador(db, NUEVA, ANTERIOR);
  await sql.raw(`DROP SEQUENCE ${NUEVA}`).execute(db);
}
