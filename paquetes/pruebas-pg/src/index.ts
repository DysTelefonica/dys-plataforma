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

/**
 * `pool.end()` termina antes de que el servidor cierre cada conexión y deja de escuchar sus errores: si la base se borra
 * a la fuerza en ese momento, el corte (57P01) llega sin nadie que lo recoja y la ejecución falla con todo en verde.
 * El tope es para una conexión olvidada: pasado, `FORCE` la corta como siempre.
 */
async function esperarSinConexiones(cliente: pg.Client, nombre: string): Promise<void> {
  const limite = Date.now() + 5_000;
  while (Date.now() < limite) {
    const { rowCount } = await cliente.query("SELECT 1 FROM pg_stat_activity WHERE datname = $1", [
      nombre,
    ]);
    if (rowCount === 0) return;
    await new Promise((listo) => setTimeout(listo, 20));
  }
}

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
      await esperarSinConexiones(limpieza, nombre);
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
