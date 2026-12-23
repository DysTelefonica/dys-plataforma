import { type Kysely, sql } from "kysely";

/**
 * Lleva cada secuencia de identidad de `esquema` al máximo de su columna (o a 1 sin consumir si
 * la tabla está vacía). Tras insertar ids legacy explícitos, el siguiente alta continúa después
 * del máximo; es lo que hace el cargador del ensayo (`load_legacy.py`).
 */
export async function ajustarIdentidades<DB>(db: Kysely<DB>, esquema: string): Promise<void> {
  const columnas = await sql<{ table_name: string; column_name: string }>`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = ${esquema} AND is_identity = 'YES'
    ORDER BY table_name`.execute(db);
  for (const { table_name: tabla, column_name: columna } of columnas.rows) {
    await sql`
      SELECT setval(
        pg_get_serial_sequence(${`${esquema}.${tabla}`}, ${columna}),
        COALESCE(max, 1), max IS NOT NULL)
      FROM (SELECT max(${sql.id(columna)}) AS max FROM ${sql.table(`${esquema}.${tabla}`)}) m`.execute(
      db,
    );
  }
}
