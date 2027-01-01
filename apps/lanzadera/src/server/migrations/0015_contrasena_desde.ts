import { type Kysely, sql } from "kysely";

/**
 * Desde cuándo tiene cada persona su contraseña de la web. Las cuentas que ya existen empiezan el día de la
 * migración: las fechas del Access son de otra contraseña. Solo añade.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .alterTable("usuarios")
    .addColumn("contrasena_desde", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .alterTable("usuarios")
    .dropColumn("contrasena_desde")
    .execute();
}
