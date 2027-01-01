import type { StructuredLogger } from "@dys/registro";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** Las tablas que ya usa alguna consulta: cada una se declara con la primera. */
export type Database = {
  "noconformidades.auditoria": {
    momento: Date;
    actor_id: number;
    sujeto_id: number;
    modo: "ver" | "actuar";
    metodo: string;
    ruta: string;
    correlacion: string;
  };
};

/** El servidor pide `Database`; las migraciones, que crean las tablas, no declaran ninguna. */
export function createDb<T = unknown>(databaseUrl: string, logger: StructuredLogger): Kysely<T> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    // 57P01: el servidor cerró la conexión al apagarse; no es un fallo de la aplicación.
    if ((err as { code?: string }).code === "57P01") return;
    logger.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
      category: "dependency",
      dependency: { type: "database", target: "postgresql", operation: "pool" },
    });
  });
  // El pool solo atiende a las conexiones libres: sin esto, perder una en uso tiraría el servidor. Lo que se estuviera
  // haciendo con ella falla por su cuenta.
  pool.on("connect", (cliente) => {
    cliente.on("error", (err) => {
      const { code } = err as { code?: string };
      if (code === "57P01") return;
      logger.warn("dependency.connection_closed", "PostgreSQL connection lost", {
        category: "dependency",
        dependency: { type: "database", target: "postgresql", operation: "connection" },
        details: { code },
      });
    });
  });
  return new Kysely<T>({ dialect: new PostgresDialect({ pool }) });
}
