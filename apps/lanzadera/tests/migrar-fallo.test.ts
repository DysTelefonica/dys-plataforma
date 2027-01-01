import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";
import { expect, it } from "vitest";
import { createDb } from "../src/server/db.js";
import { migrateToLatest } from "../src/server/migrator.js";

it("una migración que falla sale con 1 y deja un texto fijo y el código, sin el mensaje del error", () => {
  const { status, stderr } = spawnSync(
    process.execPath,
    ["--conditions=development", "--import", "tsx", join("src", "server", "migrate.ts")],
    {
      cwd: join(import.meta.dirname, ".."),
      encoding: "utf8",
      // El puerto 1 no lo escucha nadie.
      env: { ...process.env, DATABASE_URL: "postgres://persona_prueba@127.0.0.1:1/base" },
    },
  );
  expect(status).toBe(1);
  const linea = stderr.split("\n").find((l) => l.startsWith("{"));
  expect(JSON.parse(linea ?? "{}")).toMatchObject({
    log: { level: "FATAL" },
    message: "Database migration failed",
    error: { code: "ECONNREFUSED" },
  });
  expect(stderr).not.toContain("connect ECONNREFUSED");
});

/** Una migración de mentira: crea su tabla y tarda un poco, para que dos ejecuciones se crucen. */
const crea = (tabla: string, falla = false): Migration => ({
  up: async (db) => {
    await sql`CREATE TABLE ${sql.table(`lanzadera.${tabla}`)} (id int)`.execute(db);
    await sql`SELECT pg_sleep(0.1)`.execute(db);
    if (falla) throw new Error("fallo de prueba");
  },
});
const conjunto = (migraciones: Record<string, Migration>) => ({
  getMigrations: async () => migraciones,
});
const vacia = () => crearBd({ conectar: createDb, migrar: async () => {} }, false);

async function aplicado<T>(db: Kysely<T>) {
  const tablas = await sql<{ n: string }>`SELECT tablename AS n FROM pg_tables
    WHERE schemaname = 'lanzadera' AND tablename LIKE 'prueba%' ORDER BY 1`.execute(db);
  const anotadas = await sql<{ n: string }>`SELECT name AS n FROM lanzadera.kysely_migration
    ORDER BY 1`.execute(db);
  return { tablas: tablas.rows.map((r) => r.n), anotadas: anotadas.rows.map((r) => r.n) };
}

it("si falla la tercera, las dos primeras quedan aplicadas y al repetir se sigue por ella", async () => {
  const bd = await vacia();
  const con = (falla: boolean) =>
    conjunto({
      "0001_a": crea("prueba_a"),
      "0002_b": crea("prueba_b"),
      "0003_c": crea("prueba_c", falla),
      "0004_d": crea("prueba_d"),
    });
  const lineas = async (falla: boolean) => {
    const { error, results } = await migrateToLatest(bd.db, con(falla));
    return { error, lineas: results?.map((r) => `${r.status}: ${r.migrationName}`) };
  };
  try {
    expect(await lineas(true)).toEqual({
      error: new Error("fallo de prueba"),
      lineas: ["Success: 0001_a", "Success: 0002_b", "Error: 0003_c", "NotExecuted: 0004_d"],
    });
    expect(await aplicado(bd.db)).toEqual({
      tablas: ["prueba_a", "prueba_b"],
      anotadas: ["0001_a", "0002_b"],
    });
    expect(await lineas(false)).toEqual({
      error: undefined,
      lineas: ["Success: 0003_c", "Success: 0004_d"],
    });
    expect((await aplicado(bd.db)).anotadas).toEqual(["0001_a", "0002_b", "0003_c", "0004_d"]);
    expect(await lineas(false)).toEqual({ error: undefined, lineas: [] });
  } finally {
    await bd.cerrar();
  }
});

it("dos ejecuciones a la vez aplican cada migración una sola vez y acaban con todas", async () => {
  const bd = await vacia();
  const otra = createDb(bd.url);
  const nombres = ["0001_a", "0002_b", "0003_c"];
  const tres = conjunto(Object.fromEntries(nombres.map((n) => [n, crea(`prueba_${n}`)])));
  const ejecutar = async (db: typeof otra) => {
    const { error, results } = await migrateToLatest(db, tres);
    expect(error).toBeUndefined();
    // Al terminar cualquiera de las dos, ya están todas.
    expect((await aplicado(db)).anotadas).toEqual(nombres);
    return results?.map((r) => r.migrationName) ?? [];
  };
  try {
    const hechas = await Promise.all([ejecutar(bd.db), ejecutar(otra)]);
    expect(hechas.flat().sort()).toEqual(nombres);
  } finally {
    await otra.destroy();
    await bd.cerrar();
  }
});
