import { randomBytes } from "node:crypto";
import pg from "pg";
import { inject } from "vitest";
// Trae el tipo de `inject("pgAdminUrl")` (ampliación de `ProvidedContext`).
import type {} from "./global-setup.js";

export type BdTemporal<Db extends { destroy(): Promise<void> }> = {
  url: string;
  db: Db;
  /** Cierra la conexión y borra la base. */
  cerrar: () => Promise<void>;
};

export type OpcionesBd<Db extends { destroy(): Promise<void> }> = {
  /** Abre el cliente de la aplicación (p. ej. Kysely) sobre la base recién creada. */
  conectar: (url: string) => Db;
  /** Aplica las migraciones de la aplicación; si falla, lanza. */
  migrar: (db: Db) => Promise<void>;
};

/** Base vacía y propia dentro del PostgreSQL desechable; con `migrar` aplica las migraciones de la aplicación. */
export async function crearBd<Db extends { destroy(): Promise<void> }>(
  opciones: OpcionesBd<Db>,
  migrar = true,
): Promise<BdTemporal<Db>> {
  const admin = new URL(inject("pgAdminUrl"));
  const nombre = `t_${randomBytes(6).toString("hex")}`;
  const cliente = new pg.Client({ connectionString: admin.href });
  await cliente.connect();
  await cliente.query(`CREATE DATABASE ${nombre}`);
  await cliente.end();

  admin.pathname = `/${nombre}`;
  const url = admin.href;
  const db = opciones.conectar(url);
  if (migrar) await opciones.migrar(db);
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

export {
  type Columna,
  compararInstantaneas,
  type ExcepcionCheck,
  ensancha,
  type Incumplimiento,
  type Indice,
  type Instantanea,
  type OpcionesSoloAnade,
  type Restriccion,
  type ResultadoSoloAnade,
  tomarInstantanea,
  verificarMigracionesSoloAnaden,
} from "./solo-anade.js";
