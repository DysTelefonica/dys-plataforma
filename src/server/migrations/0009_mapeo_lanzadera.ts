import { type Kysely, sql } from "kysely";

/**
 * Mapeo de cada usuario de la web a la persona del legacy, en el esquema `expedientes` (solo
 * aditivo): `id_lanzadera` (`TbUsuariosAplicaciones.ID`) y `usuario_red` (`UsuarioRed`, la clave con
 * la que el Access identifica a la persona en `TbConfMostrarEstado`). Los lee el adaptador
 * provisional del puerto de identidad; el adaptador de la Lanzadera los leerá del legacy.
 *
 * Las filas que ya existan se rellenan con la misma regla que la semilla: `id_lanzadera` =
 * 900000 + su orden por `id` (rango reservado, sin choque con ids reales) y `usuario_red` = la
 * parte local del correo solo si es de `@ejemplo.test`; si no (las cuentas de demostración del
 * entorno de pruebas pueden llevar un correo real), uno sintético `usuario.web.<n>`, para no
 * guardar nunca un usuario de red real.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE expedientes.usuarios
    ADD COLUMN id_lanzadera integer,
    ADD COLUMN usuario_red varchar(255)`.execute(db);
  await sql`UPDATE expedientes.usuarios u
    SET id_lanzadera = 900000 + o.n,
      usuario_red = CASE WHEN lower(u.email) LIKE '%@ejemplo.test'
        THEN split_part(u.email, '@', 1) ELSE 'usuario.web.' || o.n END
    FROM (SELECT id, row_number() OVER (ORDER BY id) AS n FROM expedientes.usuarios) o
    WHERE o.id = u.id`.execute(db);
  await sql`ALTER TABLE expedientes.usuarios
    ADD CONSTRAINT usuarios_id_lanzadera_key UNIQUE (id_lanzadera)`.execute(db);
  await sql`CREATE UNIQUE INDEX usuarios_usuario_red_ci
    ON expedientes.usuarios (lower(usuario_red))`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP INDEX expedientes.usuarios_usuario_red_ci`.execute(db);
  await sql`ALTER TABLE expedientes.usuarios
    DROP CONSTRAINT usuarios_id_lanzadera_key,
    DROP COLUMN usuario_red,
    DROP COLUMN id_lanzadera`.execute(db);
}
