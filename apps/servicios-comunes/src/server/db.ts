import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** Sin tablas de negocio todavía: el esquema `desarrollo` solo lleva sus tablas de migraciones. */
export type Database = Record<string, never>;

export function createDb(databaseUrl: string): Kysely<Database> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    // 57P01: el servidor cerró la conexión al apagarse; no es un fallo de la aplicación.
    if ((err as { code?: string }).code === "57P01") return;
    console.error("Error inesperado en una conexión inactiva de PostgreSQL:", err);
  });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
