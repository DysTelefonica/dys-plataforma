import { type Kysely, sql } from "kysely";

/**
 * Lo que se hace viendo la aplicación como otra persona o actuando por ella. Las dos personas van solo por su
 * identificador de la Lanzadera, que es el que trae el pase: sin clave ajena, porque aquí no hay tabla de personas.
 * Es de solo inserciones, como las auditorías de la Lanzadera: la base no deja cambiarla, borrarla ni vaciarla.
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

  await sql`CREATE FUNCTION noconformidades.auditoria_solo_inserciones() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'auditoria solo admite inserciones';
    END $$`.execute(db);
  await sql`CREATE TRIGGER auditoria_solo_inserciones
    BEFORE UPDATE OR DELETE ON noconformidades.auditoria
    FOR EACH ROW EXECUTE FUNCTION noconformidades.auditoria_solo_inserciones()`.execute(db);
  await sql`CREATE TRIGGER auditoria_sin_vaciar
    BEFORE TRUNCATE ON noconformidades.auditoria
    FOR EACH STATEMENT EXECUTE FUNCTION noconformidades.auditoria_solo_inserciones()`.execute(db);
}
