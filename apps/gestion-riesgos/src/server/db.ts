import type { StructuredLogger } from "@dys/registro";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** Tables queried by the server; each table is added when its first query lands. */
export type Database = {
  "gestionriesgos.auditoria": {
    momento: Date;
    actor_id: number;
    sujeto_id: number;
    modo: "ver" | "actuar";
    metodo: string;
    ruta: string;
    correlacion: string;
  };
};

/** Server code requests `Database`; migrations create tables and use `unknown`. */
export function createDb<T = unknown>(databaseUrl: string, logger: StructuredLogger): Kysely<T> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    // 57P01: server terminated connection on shutdown; not an application error.
    if ((err as { code?: string }).code === "57P01") return;
    logger.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
      category: "dependency",
      dependency: { type: "database", target: "postgresql", operation: "pool" },
    });
  });
  return new Kysely<T>({ dialect: new PostgresDialect({ pool }) });
}
