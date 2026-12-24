import { type Kysely, sql } from "kysely";

/** Auditoría de la entrada en cada aplicación por la puerta: quién, en cuál y con qué resultado. Solo añade. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .createTable("entradas_aplicacion")
    .addColumn("id", "bigint", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("momento", "timestamptz", (c) => c.notNull())
    // La clave de la sesión (un hash). Sin referencia: las sesiones se borran al salir y la auditoría se queda.
    .addColumn("sesion_id", "text", (c) => c.notNull())
    .addColumn("aplicacion", "text", (c) => c.notNull())
    // Quien ha iniciado sesión, también durante una suplantación.
    .addColumn("actor_id", "integer", (c) => c.notNull().references("lanzadera.usuarios.id"))
    // La persona vista y su suplantación; `null` si entra en su propio nombre.
    .addColumn("sujeto_id", "integer", (c) => c.references("lanzadera.usuarios.id"))
    .addColumn("suplantacion_id", "integer", (c) => c.references("lanzadera.suplantaciones.id"))
    .addColumn("resultado", "text", (c) => c.notNull())
    .addCheckConstraint(
      "entradas_aplicacion_resultado",
      sql`resultado in ('entrada', 'sin_acceso', 'solo_lectura', 'suplantacion_terminada')`,
    )
    .addCheckConstraint(
      "entradas_aplicacion_suplantacion",
      sql`(sujeto_id is null) = (suplantacion_id is null)`,
    )
    // Una fila por sesión, aplicación y resultado; durante una suplantación, por suplantación.
    .addUniqueConstraint(
      "entradas_aplicacion_una_vez",
      ["sesion_id", "aplicacion", "suplantacion_id", "resultado"],
      (c) => c.nullsNotDistinct(),
    )
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.withSchema("lanzadera").dropTable("entradas_aplicacion").execute();
}
