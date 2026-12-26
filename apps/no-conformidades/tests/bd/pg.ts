import { crearBd as crearBdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import type { Kysely } from "kysely";
import { createDb } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
export const conectar = (url: string) => createDb(url, logger);

/** Base propia dentro del PostgreSQL desechable; con `migrar` aplica la réplica y la cadena web. */
export function crearBd(migrar: boolean) {
  return crearBdTemporal<Kysely<unknown>>(
    {
      conectar,
      migrar: async (db) => {
        const { error } = await migrarReplica(db);
        if (error) throw error;
      },
    },
    migrar,
  );
}

export type BdTemporal = Awaited<ReturnType<typeof crearBd>>;
