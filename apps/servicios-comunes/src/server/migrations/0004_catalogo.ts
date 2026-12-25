import { type Kysely, sql } from "kysely";

/*
 * Catálogo de funciones de cada aplicación. `aplicacion` es la clave del pase y `usuario_id`, el identificador de
 * la persona en él: este servicio no tiene tabla de personas, así que guarda el nombre de quien participa.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  // Una fila por persona que ha respondido alguna vez. `terminado_en` y su versión, solo con «He terminado».
  await sql`
    CREATE TABLE desarrollo.catalogo_participantes (
      aplicacion text NOT NULL
        CONSTRAINT catalogo_participantes_aplicacion CHECK (aplicacion ~ '^[a-z][a-z0-9-]{1,39}$'),
      usuario_id text NOT NULL
        CONSTRAINT catalogo_participantes_usuario CHECK (btrim(usuario_id) <> ''),
      nombre text NOT NULL,
      terminado_en timestamptz,
      terminado_version text,
      CONSTRAINT catalogo_participantes_pk PRIMARY KEY (aplicacion, usuario_id),
      CONSTRAINT catalogo_participantes_terminado CHECK (
        (terminado_en IS NULL) = (terminado_version IS NULL))
    )`.execute(db);
  // Sin decisión ni comentario no hay fila. `version` es la del catálogo con la que se respondió.
  await sql`
    CREATE TABLE desarrollo.catalogo_respuestas (
      aplicacion text NOT NULL,
      usuario_id text NOT NULL,
      funcion_id text NOT NULL,
      decision text
        CONSTRAINT catalogo_respuestas_decision CHECK (decision IN ('queda','depreca','nose')),
      comentario text NOT NULL DEFAULT ''
        CONSTRAINT catalogo_respuestas_comentario CHECK (char_length(comentario) <= 2000),
      version text NOT NULL,
      actualizada_en timestamptz NOT NULL,
      CONSTRAINT catalogo_respuestas_pk PRIMARY KEY (aplicacion, usuario_id, funcion_id),
      CONSTRAINT catalogo_respuestas_participante FOREIGN KEY (aplicacion, usuario_id)
        REFERENCES desarrollo.catalogo_participantes (aplicacion, usuario_id) ON DELETE CASCADE,
      CONSTRAINT catalogo_respuestas_con_contenido CHECK (decision IS NOT NULL OR comentario <> '')
    )`.execute(db);
  // Lo respondido con «Actuar como»: quién lo hizo de verdad y en nombre de quién. Solo se añaden filas.
  await sql`
    CREATE TABLE desarrollo.catalogo_suplantaciones (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      aplicacion text NOT NULL,
      usuario_id text NOT NULL,
      actor_id text NOT NULL,
      actor_nombre text NOT NULL,
      accion text NOT NULL
        CONSTRAINT catalogo_suplantaciones_accion CHECK (accion IN ('responder','terminar')),
      funcion_id text,
      hecho_en timestamptz NOT NULL,
      CONSTRAINT catalogo_suplantaciones_funcion CHECK ((accion = 'responder') = (funcion_id IS NOT NULL))
    )`.execute(db);
}

/** Solo para desarrollo y pruebas: borra las respuestas. */
export async function down(db: Kysely<unknown>): Promise<void> {
  if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("down solo se admite en development y test");
  }
  await sql`DROP TABLE desarrollo.catalogo_suplantaciones`.execute(db);
  await sql`DROP TABLE desarrollo.catalogo_respuestas`.execute(db);
  await sql`DROP TABLE desarrollo.catalogo_participantes`.execute(db);
}
