import { type Kysely, sql } from "kysely";

/**
 * Auditoría del inicio de sesión, sus rechazos, la salida y la caducidad. Solo añade y es de solo inserciones, como
 * `auditoria_administracion`.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .createTable("accesos_sesion")
    .addColumn("id", "bigint", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    .addColumn("evento", "text", (c) => c.notNull())
    // Por qué se rechaza; `null` en los demás eventos.
    .addColumn("motivo", "text")
    // `null` si el correo escrito no es de nadie. Lo escrito no se guarda: a veces es la contraseña.
    .addColumn("usuario_id", "integer", (c) => c.references("lanzadera.usuarios.id"))
    // La clave de la sesión (un hash), la misma de `entradas_aplicacion`; `null` en los rechazos.
    .addColumn("sesion_id", "text")
    // `null` en la caducidad: no la provoca ninguna petición de la persona.
    .addColumn("ip", "text")
    .addCheckConstraint(
      "accesos_sesion_evento",
      sql`evento in ('entrada', 'rechazo', 'salida', 'caducidad')`,
    )
    .addCheckConstraint(
      "accesos_sesion_motivo",
      sql`case when evento = 'rechazo'
        then coalesce(motivo in ('contrasena', 'bloqueo', 'no_activa', 'desconocida'), false)
          and (usuario_id is null) = (motivo = 'desconocida') and sesion_id is null
        else motivo is null and usuario_id is not null and sesion_id is not null end`,
    )
    .execute();

  await sql`CREATE FUNCTION lanzadera.accesos_sesion_solo_inserciones() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'accesos_sesion solo admite inserciones';
    END $$`.execute(db);
  await sql`CREATE TRIGGER accesos_sesion_solo_inserciones
    BEFORE UPDATE OR DELETE ON lanzadera.accesos_sesion
    FOR EACH ROW EXECUTE FUNCTION lanzadera.accesos_sesion_solo_inserciones()`.execute(db);
  await sql`CREATE TRIGGER accesos_sesion_sin_vaciar
    BEFORE TRUNCATE ON lanzadera.accesos_sesion
    FOR EACH STATEMENT EXECUTE FUNCTION lanzadera.accesos_sesion_solo_inserciones()`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.withSchema("lanzadera").dropTable("accesos_sesion").execute();
  await sql`DROP FUNCTION lanzadera.accesos_sesion_solo_inserciones()`.execute(db);
}
