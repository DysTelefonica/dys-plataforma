import { type Kysely, sql } from "kysely";

const ORDENES =
  "'alta-persona','editar-datos-persona','cambiar-permisos-persona','quitar-permisos-persona'";
const ESTADOS = "'pendiente','confirmada','rechazada','caducada','obsoleta'";

/*
 * Confirmaciones pendientes de operaciones de personas y permisos pedidas con un token personal: el servidor guarda la
 * operación validada y un resumen propio, sin ejecutarla, hasta que la persona administradora dice «sí» o «no» desde
 * su sesión en la web (caducan a los 30 minutos). Solo se añade una tabla nueva; lo existente no se toca.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE lanzadera.confirmaciones_pendientes (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      usuario_id integer NOT NULL REFERENCES lanzadera.usuarios (id),
      token_id integer NOT NULL REFERENCES lanzadera.tokens_personales (id),
      token_nombre text NOT NULL
        CONSTRAINT confirmaciones_token_nombre_longitud CHECK (btrim(token_nombre) <> '' AND char_length(token_nombre) <= 200),
      orden text NOT NULL
        CONSTRAINT confirmaciones_orden_valida CHECK (orden IN (${sql.raw(ORDENES)})),
      sujeto_id integer REFERENCES lanzadera.usuarios (id),
      datos jsonb NOT NULL,
      texto text NOT NULL
        CONSTRAINT confirmaciones_texto_longitud CHECK (btrim(texto) <> '' AND char_length(texto) <= 2000),
      estado text NOT NULL DEFAULT 'pendiente'
        CONSTRAINT confirmaciones_estado_valido CHECK (estado IN (${sql.raw(ESTADOS)})),
      creado_en timestamptz NOT NULL,
      caduca_en timestamptz NOT NULL,
      resuelto_en timestamptz,
      CONSTRAINT confirmaciones_caduca_despues CHECK (caduca_en > creado_en),
      CONSTRAINT confirmaciones_resuelto_coherente CHECK ((estado = 'pendiente') = (resuelto_en IS NULL))
    )`.execute(db);
  await sql`
    CREATE INDEX confirmaciones_pendientes_usuario_estado_caduca_idx
      ON lanzadera.confirmaciones_pendientes (usuario_id, estado, caduca_en)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE lanzadera.confirmaciones_pendientes`.execute(db);
}
