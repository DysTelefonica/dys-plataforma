import { type Kysely, sql } from "kysely";

/*
 * Quién actuó con un token personal («su asistente»): el número del token y su nombre, en el movimiento del historial. Solo
 * se añade: dos columnas que admiten vacío. En lo que ya había quedan vacías (no hubo tokens) y en lo que haga la persona
 * en la web seguirán vacías.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE desarrollo.movimientos ADD COLUMN token_id integer`.execute(db);
  await sql`
    ALTER TABLE desarrollo.movimientos ADD COLUMN token_nombre text
      CONSTRAINT movimientos_token_nombre_longitud CHECK (btrim(token_nombre) <> '' AND char_length(token_nombre) <= 200)`.execute(
    db,
  );
}

/** Solo para desarrollo y pruebas: quita las dos columnas. */
export async function down(db: Kysely<unknown>): Promise<void> {
  if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("down solo se admite en development y test");
  }
  await sql`ALTER TABLE desarrollo.movimientos DROP COLUMN token_nombre`.execute(db);
  await sql`ALTER TABLE desarrollo.movimientos DROP COLUMN token_id`.execute(db);
}
