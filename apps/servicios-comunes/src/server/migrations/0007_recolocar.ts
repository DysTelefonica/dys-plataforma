import { type Kysely, sql } from "kysely";

const TIPOS_ANTES =
  "'alta','planificar','descartar','fechas','personas','vincular','desvincular','paso','ficha','comentario','pantallazo','vincular_tarde','retirar_pantallazo'";

/*
 * Recolocar una tarea a cualquier columna. Solo se añade: un tipo de movimiento nuevo y, en la ronda, cuándo y por qué
 * se cerró sin ficha (al sacar la tarea de desarrollo o prueba con un salto). Vacíos, la ronda se cerró con su ficha o
 * sigue abierta.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE desarrollo.rondas ADD COLUMN cerrada_en timestamptz`.execute(db);
  await sql`ALTER TABLE desarrollo.rondas ADD COLUMN cerrada_motivo text`.execute(db);
  await sql`ALTER TABLE desarrollo.movimientos DROP CONSTRAINT movimientos_tipo_valido`.execute(db);
  await sql`
    ALTER TABLE desarrollo.movimientos ADD CONSTRAINT movimientos_tipo_valido
      CHECK (tipo IN (${sql.raw(TIPOS_ANTES)},'recolocar'))`.execute(db);
}

/** Solo para desarrollo y pruebas: borra las marcas de cierre y los movimientos de recolocar. */
export async function down(db: Kysely<unknown>): Promise<void> {
  if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("down solo se admite en development y test");
  }
  await sql`DELETE FROM desarrollo.movimientos WHERE tipo = 'recolocar'`.execute(db);
  await sql`ALTER TABLE desarrollo.movimientos DROP CONSTRAINT movimientos_tipo_valido`.execute(db);
  await sql`
    ALTER TABLE desarrollo.movimientos ADD CONSTRAINT movimientos_tipo_valido
      CHECK (tipo IN (${sql.raw(TIPOS_ANTES)}))`.execute(db);
  await sql`ALTER TABLE desarrollo.rondas DROP COLUMN cerrada_motivo`.execute(db);
  await sql`ALTER TABLE desarrollo.rondas DROP COLUMN cerrada_en`.execute(db);
}
