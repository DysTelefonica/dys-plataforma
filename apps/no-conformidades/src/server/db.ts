import type { StructuredLogger } from "@dys/registro";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** Sin tablas declaradas: cada una llega con la primera consulta que la use. */
export function createDb(databaseUrl: string, logger: StructuredLogger): Kysely<unknown> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    // 57P01: el servidor cerró la conexión al apagarse; no es un fallo de la aplicación.
    if ((err as { code?: string }).code === "57P01") return;
    logger.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
      category: "dependency",
      dependency: { type: "database", target: "postgresql", operation: "pool" },
    });
  });
  return new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
}
