import { type Kysely, sql } from "kysely";

const TIPOS_ANTES =
  "'alta','planificar','descartar','fechas','personas','vincular','desvincular','paso','ficha','comentario','pantallazo','vincular_tarde','retirar_pantallazo','recolocar'";

/*
 * Editar el título, la descripción y la pantalla de una tarea. Solo se añade: un tipo de movimiento nuevo, «editar»,
 * que guarda en su texto lo que había antes.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE desarrollo.movimientos DROP CONSTRAINT movimientos_tipo_valido`.execute(db);
  await sql`
    ALTER TABLE desarrollo.movimientos ADD CONSTRAINT movimientos_tipo_valido
      CHECK (tipo IN (${sql.raw(TIPOS_ANTES)},'editar'))`.execute(db);
}

/** Solo para desarrollo y pruebas: borra los movimientos de editar. */
export async function down(db: Kysely<unknown>): Promise<void> {
  if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("down solo se admite en development y test");
  }
  await sql`DELETE FROM desarrollo.movimientos WHERE tipo = 'editar'`.execute(db);
  await sql`ALTER TABLE desarrollo.movimientos DROP CONSTRAINT movimientos_tipo_valido`.execute(db);
  await sql`
    ALTER TABLE desarrollo.movimientos ADD CONSTRAINT movimientos_tipo_valido
      CHECK (tipo IN (${sql.raw(TIPOS_ANTES)}))`.execute(db);
}
