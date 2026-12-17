import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  const s = db.withSchema("expedientes").schema;

  await s
    .createTable("suplantaciones")
    .addColumn("id", "integer", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("actor_id", "integer", (c) => c.notNull().references("expedientes.usuarios.id"))
    .addColumn("sujeto_id", "integer", (c) => c.notNull().references("expedientes.usuarios.id"))
    .addColumn("motivo", "text", (c) => c.notNull())
    .addColumn("inicio", "timestamptz", (c) => c.notNull())
    .addColumn("fin_previsto", "timestamptz", (c) => c.notNull())
    .addColumn("fin_real", "timestamptz")
    .addColumn("modo_actuar_desde", "timestamptz")
    .addColumn("motivo_actuar", "text")
    .addColumn("finalizada_por", "text", (c) =>
      c.check(sql`finalizada_por in ('actor', 'caducada')`),
    )
    .addCheckConstraint(
      "suplantaciones_actuar_completo",
      sql`(modo_actuar_desde is null) = (motivo_actuar is null)`,
    )
    .addCheckConstraint(
      "suplantaciones_fin_completo",
      sql`(fin_real is null) = (finalizada_por is null)`,
    )
    .execute();

  await s
    .createTable("auditoria")
    .addColumn("id", "bigint", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    .addColumn("actor_id", "integer", (c) => c.notNull().references("expedientes.usuarios.id"))
    .addColumn("sujeto_id", "integer", (c) => c.references("expedientes.usuarios.id"))
    .addColumn("suplantacion_id", "integer", (c) => c.references("expedientes.suplantaciones.id"))
    .addColumn("metodo", "text", (c) => c.notNull())
    .addColumn("ruta", "text", (c) => c.notNull())
    .addColumn("ip", "text", (c) => c.notNull())
    .addColumn("resultado", "integer")
    .addColumn("detalle", "jsonb", (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
    .execute();
  await s
    .createIndex("auditoria_suplantacion_idx")
    .on("auditoria")
    .columns(["suplantacion_id", "id"])
    .execute();

  await s
    .createTable("avisos_usuario")
    .addColumn("id", "integer", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("usuario_id", "integer", (c) =>
      c.notNull().references("expedientes.usuarios.id").onDelete("cascade"),
    )
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    .addColumn("texto", "text", (c) => c.notNull())
    .addColumn("leido", "boolean", (c) => c.notNull().defaultTo(false))
    .execute();

  await s
    .alterTable("sesiones")
    .addColumn("suplantacion_id", "integer", (c) => c.references("expedientes.suplantaciones.id"))
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  const s = db.withSchema("expedientes").schema;
  await s.alterTable("sesiones").dropColumn("suplantacion_id").execute();
  await s.dropTable("avisos_usuario").execute();
  await s.dropTable("auditoria").execute();
  await s.dropTable("suplantaciones").execute();
}
