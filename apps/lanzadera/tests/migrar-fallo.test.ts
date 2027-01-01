import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { sql } from "kysely";
import { expect, it } from "vitest";
import { conBd } from "./helpers.js";

/** `migrate.js` como proceso, con lo que deja en el registro. */
function migrar(entorno: Record<string, string>) {
  const { status, stderr } = spawnSync(
    process.execPath,
    ["--conditions=development", "--import", "tsx", join("src", "server", "migrate.ts")],
    {
      cwd: join(import.meta.dirname, ".."),
      encoding: "utf8",
      env: { ...process.env, ...entorno },
    },
  );
  const lineas = stderr.split("\n").filter((l) => l.startsWith("{"));
  return { status, stderr, lineas: lineas.map((l) => JSON.parse(l)) };
}
// El puerto 1 no lo escucha nadie.
const NADIE = "postgres://persona_prueba@127.0.0.1:1/base";

it.each([
  ["sin réplica", {}],
  ["con réplica", { MIGRAR_REPLICA: "1" }],
])(
  "%s, una migración que falla sale con 1 y deja un texto fijo y el código, sin el mensaje del error",
  (_caso, entorno) => {
    const { status, stderr, lineas } = migrar({ DATABASE_URL: NADIE, ...entorno });
    expect(status).toBe(1);
    expect(lineas).toMatchObject([
      {
        log: { level: "FATAL" },
        message: "Database migration failed",
        error: { code: "ECONNREFUSED" },
      },
    ]);
    expect(stderr).not.toContain("connect ECONNREFUSED");
  },
);

it("si la base tiene migraciones que esta versión no conoce, las nombra", async () => {
  const nombre = "9999_de_una_version_posterior";
  await conBd((db) =>
    sql`INSERT INTO lanzadera.kysely_migration VALUES (${nombre}, now())`.execute(db),
  );
  try {
    const { status, lineas } = migrar({ DATABASE_URL: process.env.DATABASE_URL ?? "" });
    expect(status).toBe(1);
    expect(lineas).toMatchObject([
      {
        log: { level: "FATAL" },
        event: { action: "db.migrate" },
        message: `The database has migrations that this version does not know, so it cannot migrate: ${nombre}`,
      },
    ]);
  } finally {
    await conBd((db) =>
      sql`DELETE FROM lanzadera.kysely_migration WHERE name = ${nombre}`.execute(db),
    );
  }
}, 30_000);
