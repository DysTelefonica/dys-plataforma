import { type Kysely, sql } from "kysely";

/**
 * Auditoría de los cambios en personas que están en Access y no tienen cuenta en la web. Solo añade y es de solo
 * inserciones, como `auditoria_administracion`, que no sirve aquí: su sujeto es siempre una cuenta de la web.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .createTable("auditoria_personas_access")
    .addColumn("id", "bigint", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    .addColumn("actor_id", "integer", (c) => c.notNull().references("lanzadera.usuarios.id"))
    .addColumn("accion", "text", (c) => c.notNull())
    // El `id` de la fila de Access. Sin referencia: esa tabla es de Access y una migración de la web no la nombra.
    .addColumn("id_access", "integer", (c) => c.notNull())
    // Los valores anteriores; nunca nombres ni correos.
    .addColumn("detalle", "jsonb", (c) => c.notNull())
    .execute();

  await sql`CREATE FUNCTION lanzadera.auditoria_personas_access_solo_inserciones() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'auditoria_personas_access solo admite inserciones';
    END $$`.execute(db);
  await sql`CREATE TRIGGER auditoria_personas_access_solo_inserciones
    BEFORE UPDATE OR DELETE ON lanzadera.auditoria_personas_access
    FOR EACH ROW EXECUTE FUNCTION lanzadera.auditoria_personas_access_solo_inserciones()`.execute(
    db,
  );
  await sql`CREATE TRIGGER auditoria_personas_access_sin_vaciar
    BEFORE TRUNCATE ON lanzadera.auditoria_personas_access
    FOR EACH STATEMENT EXECUTE FUNCTION lanzadera.auditoria_personas_access_solo_inserciones()`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.withSchema("lanzadera").dropTable("auditoria_personas_access").execute();
  await sql`DROP FUNCTION lanzadera.auditoria_personas_access_solo_inserciones()`.execute(db);
}
