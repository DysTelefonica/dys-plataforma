import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { migrarReplica } from "../../src/server/migrator.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

let bd: BdTemporal;
beforeEach(async () => {
  bd = await crearBd();
});
afterEach(async () => {
  await bd.cerrar();
});

const replica = async () => {
  const { error } = await migrarReplica(bd.db);
  if (error) throw error;
};
const sembrar = () => ejecutar(bd, "seed.ts");

/** Rows per `*_legacy` table, leaving out the empty ones. */
async function filas(): Promise<Record<string, number>> {
  const { rows } = await sql<{ tabla: string }>`
    SELECT schemaname || '.' || tablename AS tabla FROM pg_tables
    WHERE schemaname LIKE '%\\_legacy' ORDER BY 1`.execute(bd.db);
  const cuenta: Record<string, number> = {};
  for (const { tabla } of rows) {
    const r = await sql<{ n: number }>`SELECT count(*)::int AS n FROM ${sql.table(tabla)}`.execute(
      bd.db,
    );
    if (r.rows[0]?.n) cuenta[tabla] = r.rows[0].n;
  }
  return cuenta;
}

it("siembra catálogos, personas y expedientes, y repetirla no cambia nada", async () => {
  await replica();
  expect(sembrar()).toMatchObject({ status: 0, stdout: "Semilla inventada lista.\n" });
  const sembradas = await filas();
  expect(sembradas).toEqual({
    "condor_legacy.tbestados": 9,
    "condor_legacy.tbtransiciones": 16,
    "expedientes_legacy.tbexpedientes": 4,
    "expedientes_legacy.tbexpedientesresponsables": 4,
    "expedientes_legacy.tbexpedientessuministradores": 5,
    "expedientes_legacy.tbsuministradores": 4,
    "lanzadera_legacy.tbusuariosaplicaciones": 4,
    "noconformidades_legacy.tbnoconformidades": 1,
  });
  expect(sembrar().status).toBe(0);
  expect(await filas()).toEqual(sembradas);
});

it("deja las identidades por delante de las filas sembradas", async () => {
  await replica();
  expect(sembrar().status).toBe(0);
  const { rows } = await sql<{ id: number }>`
    INSERT INTO expedientes_legacy.tbexpedientes (codexp) VALUES ('EXP-PRUEBA')
    RETURNING idexpediente AS id`.execute(bd.db);
  expect(rows).toEqual([{ id: 413 }]);
});

it("se niega en una base marcada como común, sin escribir nada", async () => {
  await replica();
  const { rows } = await sql<{ n: string }>`SELECT current_database() AS n`.execute(bd.db);
  await sql.raw(`ALTER DATABASE "${rows[0]?.n}" SET condor.base_comun = 'on'`).execute(bd.db);
  const { status, stderr } = sembrar();
  expect(status).toBe(1);
  expect(stderr).toContain("marca de base común");
  expect(await filas()).toEqual({});
});

it("se niega si las tablas legacy no las ha creado la réplica, sin escribir nada", async () => {
  await sql`CREATE SCHEMA condor_legacy`.execute(bd.db);
  await sql`CREATE TABLE condor_legacy.tbestados (idestado integer PRIMARY KEY)`.execute(bd.db);
  const { status, stderr } = sembrar();
  expect(status).toBe(1);
  expect(stderr).toContain("no consta que la réplica haya creado las tablas legacy");
  expect(await filas()).toEqual({});
});

it.each(["0001_condor_legacy", "0004_noconformidades_legacy"])(
  "se niega si no consta %s, sin escribir nada",
  async (migracion) => {
    await replica();
    await sql`DELETE FROM condor.kysely_migration_replica WHERE name = ${migracion}`.execute(bd.db);
    const { status, stderr } = sembrar();
    expect(status).toBe(1);
    expect(stderr).toContain("no consta que la réplica haya creado las tablas legacy");
    expect(await filas()).toEqual({});
  },
);

it("si falla la última tabla, no queda nada escrito", async () => {
  await replica();
  await sql`ALTER TABLE noconformidades_legacy.tbnoconformidades
    ADD CONSTRAINT falla CHECK (idnoconformidad < 0)`.execute(bd.db);
  const { status, stderr } = sembrar();
  expect(status).toBe(1);
  expect(stderr).toContain("Database seed failed");
  expect(await filas()).toEqual({});
});
