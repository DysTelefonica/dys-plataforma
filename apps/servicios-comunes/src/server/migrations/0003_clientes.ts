import { type Kysely, sql } from "kysely";

/*
 * Clientes de la entrada de máquinas. Solo se guarda el hash argon2 del secreto. Los alcances admitidos son
 * las siete combinaciones no vacías, sin repetidos y en el orden canónico (leer, actualizar, administrar);
 * `administrar` exige quién lo autoriza.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE desarrollo.clientes (
      client_id text PRIMARY KEY
        CONSTRAINT clientes_id_formato CHECK (client_id ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
      nombre text NOT NULL
        CONSTRAINT clientes_nombre_longitud CHECK (btrim(nombre) <> '' AND char_length(nombre) <= 90),
      secreto_hash text NOT NULL CONSTRAINT clientes_hash_no_vacio CHECK (btrim(secreto_hash) <> ''),
      alcances text[] NOT NULL
        CONSTRAINT clientes_alcances_validos CHECK (alcances IN (
          ARRAY['leer']::text[],
          ARRAY['actualizar']::text[],
          ARRAY['administrar']::text[],
          ARRAY['leer','actualizar']::text[],
          ARRAY['leer','administrar']::text[],
          ARRAY['actualizar','administrar']::text[],
          ARRAY['leer','actualizar','administrar']::text[])),
      autorizado_por text
        CONSTRAINT clientes_autorizado_longitud CHECK (char_length(autorizado_por) <= 100),
      version_secreto integer NOT NULL DEFAULT 1
        CONSTRAINT clientes_version_positiva CHECK (version_secreto >= 1),
      creado_en timestamptz NOT NULL,
      secreto_caduca_en timestamptz NOT NULL,
      revocado_en timestamptz,
      CONSTRAINT clientes_administrar_autorizado CHECK (
        NOT ('administrar' = ANY (alcances)) OR COALESCE(btrim(autorizado_por), '') <> '')
    )`.execute(db);
  // Qué se ha hecho con cada cliente. Nunca lleva el secreto ni su hash.
  await sql`
    CREATE TABLE desarrollo.clientes_movimientos (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      client_id text NOT NULL REFERENCES desarrollo.clientes (client_id),
      tipo text NOT NULL
        CONSTRAINT clientes_movimientos_tipo CHECK (tipo IN ('alta','rotar','revocar')),
      alcances text[] NOT NULL,
      autorizado_por text,
      version_secreto integer NOT NULL,
      hecho_en timestamptz NOT NULL
    )`.execute(db);
}

/** Solo para desarrollo y pruebas: borra los clientes. */
export async function down(db: Kysely<unknown>): Promise<void> {
  if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("down solo se admite en development y test");
  }
  await sql`DROP TABLE desarrollo.clientes_movimientos`.execute(db);
  await sql`DROP TABLE desarrollo.clientes`.execute(db);
}
