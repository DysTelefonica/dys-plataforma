import type { Kysely } from "kysely";

/** Última dirección desde la que se usó un token personal, para avisar si aparece un lugar distinto. Solo añade. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .alterTable("tokens_personales")
    .addColumn("ultimo_uso_ip", "text")
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .alterTable("tokens_personales")
    .dropColumn("ultimo_uso_ip")
    .execute();
}
