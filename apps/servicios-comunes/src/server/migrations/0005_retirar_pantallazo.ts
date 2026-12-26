import { type Kysely, sql } from "kysely";

const TIPOS_ANTES =
  "'alta','planificar','descartar','fechas','personas','vincular','desvincular','paso','ficha','comentario','pantallazo','vincular_tarde'";

/*
 * Retirar un pantallazo subido por error: la fila se queda (con su número y el momento en que se retiró) y el
 * fichero se borra del almacén. `retirado_en` vacío es un pantallazo que se sirve.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE desarrollo.pantallazos ADD COLUMN retirado_en timestamptz`.execute(db);
  await sql`ALTER TABLE desarrollo.movimientos DROP CONSTRAINT movimientos_tipo_valido`.execute(db);
  await sql`
    ALTER TABLE desarrollo.movimientos ADD CONSTRAINT movimientos_tipo_valido
      CHECK (tipo IN (${sql.raw(TIPOS_ANTES)},'retirar_pantallazo'))`.execute(db);
}

/** Solo para desarrollo y pruebas: borra las marcas de retirada y los movimientos que las contaban. */
export async function down(db: Kysely<unknown>): Promise<void> {
  if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("down solo se admite en development y test");
  }
  await sql`DELETE FROM desarrollo.movimientos WHERE tipo = 'retirar_pantallazo'`.execute(db);
  await sql`ALTER TABLE desarrollo.movimientos DROP CONSTRAINT movimientos_tipo_valido`.execute(db);
  await sql`
    ALTER TABLE desarrollo.movimientos ADD CONSTRAINT movimientos_tipo_valido
      CHECK (tipo IN (${sql.raw(TIPOS_ANTES)}))`.execute(db);
  await sql`ALTER TABLE desarrollo.pantallazos DROP COLUMN retirado_en`.execute(db);
}
