import { type Kysely, sql } from "kysely";

/**
 * Lo que se sabe de una petición de `auditoria` después de anotar su inicio: el evento que ha confirmado y el código de
 * su respuesta. Solo añade y es de solo inserciones, como `auditoria_administracion`. `auditoria` no se toca: la
 * versión anterior de la aplicación todavía completa sus propias filas.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .createTable("auditoria_resultados")
    .addColumn("id", "bigint", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("auditoria_id", "bigint", (c) => c.notNull().references("lanzadera.auditoria.id"))
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    // `null` en un evento intermedio: la petición todavía no ha respondido.
    .addColumn("resultado", "integer")
    .addColumn("detalle", "jsonb", (c) => c.notNull())
    .execute();
  // Una petición responde una sola vez: así ninguna lectura la cuenta dos veces.
  await sql`CREATE UNIQUE INDEX auditoria_resultados_una_respuesta
    ON lanzadera.auditoria_resultados (auditoria_id) WHERE resultado IS NOT NULL`.execute(db);

  await sql`CREATE FUNCTION lanzadera.auditoria_resultados_solo_inserciones() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'auditoria_resultados solo admite inserciones';
    END $$`.execute(db);
  await sql`CREATE TRIGGER auditoria_resultados_solo_inserciones
    BEFORE UPDATE OR DELETE ON lanzadera.auditoria_resultados
    FOR EACH ROW EXECUTE FUNCTION lanzadera.auditoria_resultados_solo_inserciones()`.execute(db);
  await sql`CREATE TRIGGER auditoria_resultados_sin_vaciar
    BEFORE TRUNCATE ON lanzadera.auditoria_resultados
    FOR EACH STATEMENT EXECUTE FUNCTION lanzadera.auditoria_resultados_solo_inserciones()`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.withSchema("lanzadera").dropTable("auditoria_resultados").execute();
  await sql`DROP FUNCTION lanzadera.auditoria_resultados_solo_inserciones()`.execute(db);
}
