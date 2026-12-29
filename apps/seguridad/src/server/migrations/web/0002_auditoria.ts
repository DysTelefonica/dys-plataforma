import { type Kysely, sql } from "kysely";

/**
 * Append-only audit log of requests performed while viewing or acting as another user.
 * Stores only Lanzadera numeric IDs (never names or emails) and blocks UPDATE, DELETE, and TRUNCATE.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("seguridad")
    .createTable("auditoria")
    .addColumn("id", "bigint", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    .addColumn("actor_id", "integer", (c) => c.notNull())
    .addColumn("sujeto_id", "integer", (c) => c.notNull())
    .addColumn("modo", "text", (c) => c.notNull().check(sql`modo in ('ver', 'actuar')`))
    .addColumn("metodo", "text", (c) => c.notNull())
    .addColumn("ruta", "text", (c) => c.notNull())
    .addColumn("correlacion", "text", (c) => c.notNull())
    .execute();

  await sql`CREATE FUNCTION seguridad.auditoria_solo_inserciones() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'auditoria solo admite inserciones';
    END $$`.execute(db);
  await sql`CREATE TRIGGER auditoria_solo_inserciones
    BEFORE UPDATE OR DELETE ON seguridad.auditoria
    FOR EACH ROW EXECUTE FUNCTION seguridad.auditoria_solo_inserciones()`.execute(db);
  await sql`CREATE TRIGGER auditoria_sin_vaciar
    BEFORE TRUNCATE ON seguridad.auditoria
    FOR EACH STATEMENT EXECUTE FUNCTION seguridad.auditoria_solo_inserciones()`.execute(db);
}
