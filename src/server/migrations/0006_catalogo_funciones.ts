import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  const s = db.withSchema("expedientes").schema;

  // Una fila por persona y función respondida (con decisión, con comentario o con ambos); sin
  // decisión ni comentario no hay fila. `version` es la del catálogo con la que se respondió.
  await s
    .createTable("catalogo_respuestas")
    .addColumn("usuario_id", "integer", (c) =>
      c.notNull().references("expedientes.usuarios.id").onDelete("cascade"),
    )
    .addColumn("funcion_id", "text", (c) => c.notNull())
    .addColumn("decision", "text", (c) => c.check(sql`decision in ('queda', 'depreca', 'nose')`))
    .addColumn("comentario", "text", (c) => c.notNull().defaultTo(""))
    .addColumn("version", "text", (c) => c.notNull())
    .addColumn("actualizada_en", "timestamptz", (c) => c.notNull())
    .addPrimaryKeyConstraint("catalogo_respuestas_pk", ["usuario_id", "funcion_id"])
    .addCheckConstraint(
      "catalogo_respuestas_con_contenido",
      sql`decision is not null or comentario <> ''`,
    )
    .execute();

  // Una fila por persona que ha marcado «He terminado»; desmarcarlo la borra.
  await s
    .createTable("catalogo_cierres")
    .addColumn("usuario_id", "integer", (c) =>
      c.primaryKey().references("expedientes.usuarios.id").onDelete("cascade"),
    )
    .addColumn("version", "text", (c) => c.notNull())
    .addColumn("terminado_en", "timestamptz", (c) => c.notNull())
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  const s = db.withSchema("expedientes").schema;
  await s.dropTable("catalogo_cierres").execute();
  await s.dropTable("catalogo_respuestas").execute();
}
