import { type Kysely, sql } from "kysely";

/**
 * Auditoría de los cambios en la ficha de una aplicación. Solo añade y es de solo inserciones, como
 * `auditoria_administracion`, que no sirve aquí: su sujeto es siempre una persona.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .createTable("auditoria_aplicaciones")
    .addColumn("id", "bigint", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    .addColumn("actor_id", "integer", (c) => c.notNull().references("lanzadera.usuarios.id"))
    .addColumn("accion", "text", (c) => c.notNull())
    // Sin referencia: la tabla de las aplicaciones es de Access y una migración de la web no la nombra.
    .addColumn("idaplicacion", "integer", (c) => c.notNull())
    // Por cada columna cambiada, su valor anterior y el nuevo.
    .addColumn("detalle", "jsonb", (c) => c.notNull())
    .execute();

  await sql`CREATE FUNCTION lanzadera.auditoria_aplicaciones_solo_inserciones() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'auditoria_aplicaciones solo admite inserciones';
    END $$`.execute(db);
  await sql`CREATE TRIGGER auditoria_aplicaciones_solo_inserciones
    BEFORE UPDATE OR DELETE ON lanzadera.auditoria_aplicaciones
    FOR EACH ROW EXECUTE FUNCTION lanzadera.auditoria_aplicaciones_solo_inserciones()`.execute(db);
  await sql`CREATE TRIGGER auditoria_aplicaciones_sin_vaciar
    BEFORE TRUNCATE ON lanzadera.auditoria_aplicaciones
    FOR EACH STATEMENT EXECUTE FUNCTION lanzadera.auditoria_aplicaciones_solo_inserciones()`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.withSchema("lanzadera").dropTable("auditoria_aplicaciones").execute();
  await sql`DROP FUNCTION lanzadera.auditoria_aplicaciones_solo_inserciones()`.execute(db);
}
