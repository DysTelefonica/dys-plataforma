import { type Kysely, sql } from "kysely";

/** Última actividad de cada sesión, para la caducidad por inactividad. Con el valor por defecto, la versión anterior sigue funcionando. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .alterTable("sesiones")
    .addColumn("ultima_actividad", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .alterTable("sesiones")
    .dropColumn("ultima_actividad")
    .execute();
}
