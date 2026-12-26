import { type Kysely, sql } from "kysely";

/**
 * Lo que se hace viendo la aplicación como otra persona o actuando por ella. Las dos personas van solo por su
 * identificador de la Lanzadera, que es el que trae el pase: sin clave ajena, porque aquí no hay tabla de personas.
 * La aplicación solo añade filas: nunca las cambia ni las borra.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("noconformidades")
    .createTable("auditoria")
    .addColumn("id", "bigint", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    .addColumn("actor_id", "integer", (c) => c.notNull())
    .addColumn("sujeto_id", "integer", (c) => c.notNull())
    .addColumn("modo", "text", (c) => c.notNull().check(sql`modo in ('ver', 'actuar')`))
    .addColumn("metodo", "text", (c) => c.notNull())
    .addColumn("ruta", "text", (c) => c.notNull())
    // La misma del registro: allí está cómo terminó la petición.
    .addColumn("correlacion", "text", (c) => c.notNull())
    .execute();
}
