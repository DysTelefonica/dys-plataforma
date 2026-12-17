import { randomBytes } from "node:crypto";
import type { Kysely } from "kysely";
import pg from "pg";
import { inject } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { crearMigratorReplica } from "../src/server/migrator.js";

export type BdTemporal = {
  url: string;
  db: Kysely<Database>;
  /** Cierra la conexión y borra la base. */
  cerrar: () => Promise<void>;
};

/** Base vacía y propia dentro del PostgreSQL desechable; con `migrar` aplica todas las migraciones. */
export async function crearBd(migrar = true): Promise<BdTemporal> {
  const admin = new URL(inject("pgAdminUrl"));
  const nombre = `t_${randomBytes(6).toString("hex")}`;
  const cliente = new pg.Client({ connectionString: admin.href });
  await cliente.connect();
  await cliente.query(`CREATE DATABASE ${nombre}`);
  await cliente.end();

  admin.pathname = `/${nombre}`;
  const url = admin.href;
  const db = createDb(url);
  if (migrar) {
    const { error } = await crearMigratorReplica(db).migrateToLatest();
    if (error) throw error;
  }
  return {
    url,
    db,
    cerrar: async () => {
      await db.destroy();
      const limpieza = new pg.Client({ connectionString: inject("pgAdminUrl") });
      await limpieza.connect();
      await limpieza.query(`DROP DATABASE ${nombre} WITH (FORCE)`);
      await limpieza.end();
    },
  };
}
