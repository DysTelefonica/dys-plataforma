import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  const s = db.withSchema("lanzadera").schema;

  await s
    .createTable("usuarios")
    .addColumn("id", "integer", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("email", "text", (c) => c.notNull().unique().check(sql`email = lower(email)`))
    .addColumn("nombre", "text", (c) => c.notNull())
    .addColumn("cargo", "text", (c) => c.notNull())
    .addColumn("es_admin", "boolean", (c) => c.notNull().defaultTo(false))
    .addColumn("password_hash", "text", (c) => c.notNull())
    .addColumn("fallos_login", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("bloqueado_hasta", "timestamptz")
    .execute();

  await s
    .createTable("aplicaciones")
    .addColumn("id", "integer", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("clave", "text", (c) => c.notNull().unique())
    .addColumn("nombre", "text", (c) => c.notNull())
    .addColumn("descripcion", "text", (c) => c.notNull())
    .execute();

  await s
    .createTable("accesos")
    .addColumn("usuario_id", "integer", (c) =>
      c.notNull().references("lanzadera.usuarios.id").onDelete("cascade"),
    )
    .addColumn("aplicacion_id", "integer", (c) =>
      c.notNull().references("lanzadera.aplicaciones.id").onDelete("cascade"),
    )
    .addColumn("perfil", "text", (c) =>
      c.notNull().check(sql`perfil in ('Consulta', 'Tramitación', 'Responsable')`),
    )
    .addPrimaryKeyConstraint("accesos_pk", ["usuario_id", "aplicacion_id"])
    .execute();

  await s
    .createTable("sesiones")
    .addColumn("id", "text", (c) => c.primaryKey())
    .addColumn("usuario_id", "integer", (c) =>
      c.notNull().references("lanzadera.usuarios.id").onDelete("cascade"),
    )
    .addColumn("sujeto_id", "integer", (c) =>
      c.references("lanzadera.usuarios.id").onDelete("cascade"),
    )
    .addColumn("creada_en", "timestamptz", (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn("expira_en", "timestamptz", (c) => c.notNull())
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  const s = db.withSchema("lanzadera").schema;
  await s.dropTable("sesiones").execute();
  await s.dropTable("accesos").execute();
  await s.dropTable("aplicaciones").execute();
  await s.dropTable("usuarios").execute();
}
