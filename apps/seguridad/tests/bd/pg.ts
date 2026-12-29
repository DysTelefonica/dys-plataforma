import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { crearBd as crearBdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import { type Kysely, sql } from "kysely";
import { createDb } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
export const conectar = (url: string) => createDb(url, logger);

/** Own database inside the disposable PostgreSQL; with `migrar` runs replica + web chains. */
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

/** Runs `src/server/<guion>` against this database, matching package `db:*` commands. */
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

/** Sets the shared PostgreSQL marker (`seguridad.base_comun = 'on'`) for subsequent connections. */
export async function marcarComun({ db }: BdTemporal) {
  const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(db);
  await sql.raw(`ALTER DATABASE "${rows[0]?.n}" SET seguridad.base_comun = 'on'`).execute(db);
}
