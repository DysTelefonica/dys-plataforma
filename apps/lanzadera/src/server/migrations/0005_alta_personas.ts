import { type Kysely, sql } from "kysely";

/**
 * Alta de personas por la web: enlaces de un solo uso y auditoría de la administración. Solo añade.
 * La auditoría es de solo inserciones: la aplicación no puede modificarla ni vaciarla. Quien administra la base sí podría
 * quitar los disparadores.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  const s = db.withSchema("lanzadera").schema;

  await s
    .createTable("enlaces_acceso")
    .addColumn("id", "integer", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("usuario_id", "integer", (c) =>
      c.notNull().references("lanzadera.usuarios.id").onDelete("cascade"),
    )
    // Quién lo creó; `null` si vino de una orden en el servidor.
    .addColumn("creado_por", "integer", (c) => c.references("lanzadera.usuarios.id"))
    // SHA-256 del token: el token en claro solo lo ve quien crea el enlace, una vez.
    .addColumn("token_hash", "text", (c) => c.notNull().unique())
    .addColumn("creado_en", "timestamptz", (c) => c.notNull())
    .addColumn("expira_en", "timestamptz", (c) => c.notNull())
    .addColumn("usado_en", "timestamptz")
    .addColumn("cancelado_en", "timestamptz")
    .addCheckConstraint("enlaces_acceso_un_final", sql`usado_en is null or cancelado_en is null`)
    .execute();
  await s
    .createIndex("enlaces_acceso_usuario_idx")
    .on("enlaces_acceso")
    .column("usuario_id")
    .execute();

  await s
    .createTable("auditoria_administracion")
    .addColumn("id", "bigint", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    // `null` cuando el cambio viene de una orden en el servidor y no de una persona.
    .addColumn("actor_id", "integer", (c) => c.references("lanzadera.usuarios.id"))
    .addColumn("accion", "text", (c) => c.notNull())
    .addColumn("sujeto_id", "integer", (c) => c.notNull().references("lanzadera.usuarios.id"))
    // Nunca correos, nombres, tokens ni hashes.
    .addColumn("detalle", "jsonb", (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
    .execute();

  await sql`CREATE FUNCTION lanzadera.auditoria_administracion_solo_inserciones() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'auditoria_administracion solo admite inserciones';
    END $$`.execute(db);
  await sql`CREATE TRIGGER auditoria_administracion_solo_inserciones
    BEFORE UPDATE OR DELETE ON lanzadera.auditoria_administracion
    FOR EACH ROW EXECUTE FUNCTION lanzadera.auditoria_administracion_solo_inserciones()`.execute(
    db,
  );
  await sql`CREATE TRIGGER auditoria_administracion_sin_vaciar
    BEFORE TRUNCATE ON lanzadera.auditoria_administracion
    FOR EACH STATEMENT EXECUTE FUNCTION lanzadera.auditoria_administracion_solo_inserciones()`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  const s = db.withSchema("lanzadera").schema;
  await s.dropTable("auditoria_administracion").execute();
  await sql`DROP FUNCTION lanzadera.auditoria_administracion_solo_inserciones()`.execute(db);
  await s.dropTable("enlaces_acceso").execute();
}
