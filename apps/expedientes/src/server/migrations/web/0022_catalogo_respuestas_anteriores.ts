import { type Kysely, sql } from "kysely";

/*
 * Lo que decía una respuesta del catálogo cuando se deja en blanco o se cambia. Solo se añaden filas: la base no deja
 * cambiarlas, borrarlas ni vaciar la tabla. Con «Actuar como», quién lo hizo de verdad consta en `auditoria`.
 *
 * La clave ajena no tiene `ON DELETE CASCADE`: borrar a una persona que tiene historial se rechaza en lugar de
 * llevarse sus respuestas anteriores.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE expedientes.catalogo_respuestas_anteriores (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      usuario_id integer NOT NULL REFERENCES expedientes.usuarios (id),
      funcion_id text NOT NULL,
      decision text
        CONSTRAINT catalogo_respuestas_anteriores_decision CHECK (decision IN ('queda','depreca','nose')),
      comentario text NOT NULL,
      version text NOT NULL,
      respondida_en timestamptz NOT NULL,
      quitada_en timestamptz NOT NULL,
      CONSTRAINT catalogo_respuestas_anteriores_con_contenido CHECK (decision IS NOT NULL OR comentario <> '')
    )`.execute(db);

  await sql`CREATE FUNCTION expedientes.catalogo_respuestas_anteriores_solo_inserciones() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'catalogo_respuestas_anteriores solo admite inserciones';
    END $$`.execute(db);
  await sql`CREATE TRIGGER catalogo_respuestas_anteriores_solo_inserciones
    BEFORE UPDATE OR DELETE ON expedientes.catalogo_respuestas_anteriores
    FOR EACH ROW EXECUTE FUNCTION expedientes.catalogo_respuestas_anteriores_solo_inserciones()`.execute(
    db,
  );
  await sql`CREATE TRIGGER catalogo_respuestas_anteriores_sin_vaciar
    BEFORE TRUNCATE ON expedientes.catalogo_respuestas_anteriores
    FOR EACH STATEMENT EXECUTE FUNCTION expedientes.catalogo_respuestas_anteriores_solo_inserciones()`.execute(
    db,
  );
}

/** Solo para desarrollo y pruebas: borra lo guardado. */
export async function down(db: Kysely<unknown>): Promise<void> {
  if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("down solo se admite en development y test");
  }
  await sql`DROP TABLE expedientes.catalogo_respuestas_anteriores`.execute(db);
  await sql`DROP FUNCTION expedientes.catalogo_respuestas_anteriores_solo_inserciones()`.execute(
    db,
  );
}
