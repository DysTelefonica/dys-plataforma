import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { crearBd as crearBdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import type { Kysely } from "kysely";
import { createDb } from "../../src/server/db.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const conectar = (url: string) => createDb(url, logger);

/** Own empty database inside the disposable PostgreSQL. */
export const crearBd = () =>
  crearBdTemporal<Kysely<unknown>>({ conectar, migrar: async () => {} }, false);

export type BdTemporal = Awaited<ReturnType<typeof crearBd>>;

/** Runs `src/server/<guion>` against this database, matching package `db:*` commands. */
export function ejecutar(bd: BdTemporal, guion: string, ...opciones: string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["--conditions=development", "--import", "tsx", join("src", "server", guion), ...opciones],
    {
      cwd: join(import.meta.dirname, "..", ".."),
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: bd.url },
    },
  );
  return { status, stdout, stderr };
}
