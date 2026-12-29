import { type Kysely, sql } from "kysely";

/**
 * Append-only audit log for "Ver como" and "Actuar como" sessions. Both people are stored
 * only by their Lanzadera numeric ID (no names, no foreign key). Triggers block UPDATE,
 * DELETE, and TRUNCATE at the database level.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("gestionriesgos")
    .createTable("auditoria")
    .addColumn("id", "bigint", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    .addColumn("actor_id", "integer", (c) => c.notNull())
    .addColumn("sujeto_id", "integer", (c) => c.notNull())
    .addColumn("modo", "text", (c) => c.notNull().check(sql`modo in ('ver', 'actuar')`))
    .addColumn("metodo", "text", (c) => c.notNull())
    .addColumn("ruta", "text", (c) => c.notNull())
    // Same correlation ID as structured logs, where the request outcome is recorded.
    .addColumn("correlacion", "text", (c) => c.notNull())
    .execute();

  await sql`CREATE FUNCTION gestionriesgos.auditoria_solo_inserciones() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'auditoria solo admite inserciones';
    END $$`.execute(db);
  await sql`CREATE TRIGGER auditoria_solo_inserciones
    BEFORE UPDATE OR DELETE ON gestionriesgos.auditoria
    FOR EACH ROW EXECUTE FUNCTION gestionriesgos.auditoria_solo_inserciones()`.execute(db);
  await sql`CREATE TRIGGER auditoria_sin_vaciar
    BEFORE TRUNCATE ON gestionriesgos.auditoria
    FOR EACH STATEMENT EXECUTE FUNCTION gestionriesgos.auditoria_solo_inserciones()`.execute(db);
}
