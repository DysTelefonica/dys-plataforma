import { crearBd as crearBdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { createDb, type Database } from "../src/server/db.js";
import { crearMigratorReplica } from "../src/server/migrator.js";

export type BdTemporal = {
  url: string;
  db: Kysely<Database>;
  /** Cierra la conexión y borra la base. */
  cerrar: () => Promise<void>;
};

/** Base vacía y propia dentro del PostgreSQL desechable; con `migrar` aplica todas las migraciones. */
export function crearBd(migrar = true): Promise<BdTemporal> {
  return crearBdTemporal(
    {
      conectar: createDb,
      migrar: async (db) => {
        const { error } = await crearMigratorReplica(db).migrateToLatest();
        if (error) throw error;
      },
    },
    migrar,
  );
}
