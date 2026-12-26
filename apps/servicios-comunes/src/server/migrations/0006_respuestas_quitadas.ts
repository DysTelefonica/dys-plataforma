import { type Kysely, sql } from "kysely";

/*
 * Lo que había en una respuesta del catálogo cuando quien la dio la deja en blanco. Solo se añaden filas. Si se hizo
 * con «Actuar como», la fila de `catalogo_suplantaciones` del mismo momento dice quién fue.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE desarrollo.catalogo_respuestas_quitadas (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      aplicacion text NOT NULL,
      usuario_id text NOT NULL,
      funcion_id text NOT NULL,
      decision text
        CONSTRAINT catalogo_respuestas_quitadas_decision CHECK (decision IN ('queda','depreca','nose')),
      comentario text NOT NULL,
      version text NOT NULL,
      respondida_en timestamptz NOT NULL,
      quitada_en timestamptz NOT NULL,
      CONSTRAINT catalogo_respuestas_quitadas_con_contenido CHECK (decision IS NOT NULL OR comentario <> '')
    )`.execute(db);
}

/** Solo para desarrollo y pruebas: borra lo guardado. */
export async function down(db: Kysely<unknown>): Promise<void> {
  if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("down solo se admite en development y test");
  }
  await sql`DROP TABLE desarrollo.catalogo_respuestas_quitadas`.execute(db);
}
