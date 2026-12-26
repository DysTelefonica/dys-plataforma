import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { crearBd as crearBdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import { type Kysely, sql } from "kysely";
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

/** Ejecuta `src/server/<guion>` contra esa base, como los comandos `db:*` del paquete. */
export function ejecutar(bd: BdTemporal, guion: string, ...opciones: string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      ...["--conditions=development", "--import", "tsx"],
      ...[join("src", "server", guion), ...opciones],
    ],
    {
      cwd: join(import.meta.dirname, "..", ".."),
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: bd.url },
    },
  );
  return { status, stdout, stderr };
}

/** Pone la marca del PostgreSQL común; vale para las conexiones que se abran después. */
export async function marcarComun({ db }: BdTemporal) {
  const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(db);
  await sql.raw(`ALTER DATABASE "${rows[0]?.n}" SET noconformidades.base_comun = 'on'`).execute(db);
}
