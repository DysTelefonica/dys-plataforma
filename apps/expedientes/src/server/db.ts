import { createKyselyLogHandler, type StructuredLogger } from "@dys/registro";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { LegacyTables, ReplicaLegacyTables } from "./legacy-types.js";
import { crearRegistroDeProceso } from "./registro.js";
import type { WebTables } from "./web-types.js";

export type Database = LegacyTables & ReplicaLegacyTables & WebTables;

export type CreateDbOptions = {
  logger?: StructuredLogger;
  slowQueryThresholdMs?: number;
  /**
   * Plazo máximo, en milisegundos, que PostgreSQL deja una conexión con una transacción abierta sin recibir ninguna
   * orden (`idle_in_transaction_session_timeout`): pasado, corta la conexión y la transacción se deshace, con lo que
   * se libera lo que bloqueaba. Solo lo pide el servidor; migraciones, semilla y órdenes de consola no lo usan.
   */
  idleInTransactionTimeoutMs?: number;
};

export function createDb(databaseUrl: string, options: CreateDbOptions = {}): Kysely<Database> {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    ...(options.idleInTransactionTimeoutMs !== undefined && {
      idle_in_transaction_session_timeout: options.idleInTransactionTimeoutMs,
    }),
  });
  pool.on("error", (err) => {
    if ((err as { code?: string }).code === "57P01") return;
    const registro = options.logger ?? crearRegistroDeProceso();
    registro.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
      category: "dependency",
      dependency: {
        type: "database",
        target: "postgresql",
        operation: "pool",
      },
    });
  });
  if (options.idleInTransactionTimeoutMs !== undefined) {
    // Con el plazo, PostgreSQL corta una conexión que la aplicación tiene prestada (en mitad de una transacción) y el
    // cliente lo emite como `error`; el pool solo escucha las de las conexiones libres, y sin oyente sería una excepción
    // sin capturar que tumbaría el proceso. La consulta pendiente, si la hay, falla por su cuenta.
    pool.on("connect", (client) => {
      client.on("error", (err) => {
        const code = (err as { code?: string }).code;
        if (code === "57P01") return;
        const registro = options.logger ?? crearRegistroDeProceso();
        registro.warn("dependency.connection_closed", "PostgreSQL closed a connection in use", {
          category: "dependency",
          dependency: { type: "database", target: "postgresql", operation: "connection" },
          details: { code },
        });
      });
    });
  }
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
    ...(options.logger
      ? { log: createKyselyLogHandler(options.logger, options.slowQueryThresholdMs) }
      : {}),
  });
}
