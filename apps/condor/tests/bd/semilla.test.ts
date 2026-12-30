import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ESTADOS_SEMILLA, SOLICITUDES_SEMILLA } from "../../src/server/seed-datos.js";
import { type BdTemporal, crearBd, ejecutar, marcarComun } from "./pg.js";

let bd: BdTemporal;
beforeEach(async () => {
  bd = await crearBd(true);
});
afterEach(async () => {
  await bd.cerrar();
});

it("siembra los 9 estados, solicitudes de los 4 tipos y peticiones, y es idempotente", async () => {
  expect(ejecutar(bd, "seed.ts")).toMatchObject({ status: 0 });

  const { rows: estados } = await sql<{ idestado: number }>`
    SELECT idestado FROM condor_legacy.tbestados ORDER BY idestado`.execute(bd.db);
  expect(estados.map((e) => e.idestado)).toEqual(ESTADOS_SEMILLA.map((e) => Number(e.idestado)));

  const { rows: tipos } = await sql<{ tiposolicitud: string }>`
    SELECT DISTINCT tiposolicitud FROM condor_legacy.tbsolicitudes ORDER BY tiposolicitud`.execute(
    bd.db,
  );
  expect(tipos.map((t) => t.tiposolicitud)).toEqual(["CD_CA", "CD_CA_SUB", "PC", "PC_SUB"]);

  const { rows: solicitudes } = await sql<{ n: number }>`
    SELECT count(*)::int AS n FROM condor_legacy.tbsolicitudes`.execute(bd.db);
  expect(Number(solicitudes[0]?.n)).toBe(SOLICITUDES_SEMILLA.length);

  const { rows: peticiones } = await sql<{ n: number }>`
    SELECT count(*)::int AS n FROM condor_legacy.tbpeticionessub`.execute(bd.db);
  expect(Number(peticiones[0]?.n)).toBe(3);

  expect(ejecutar(bd, "seed.ts")).toMatchObject({ status: 0 });
});

it("no siembra filas en ninguna de las 11 tablas zzbaja_* de condor_legacy", async () => {
  expect(ejecutar(bd, "seed.ts")).toMatchObject({ status: 0 });
  const { rows: tablas } = await sql<{ tabla: string }>`
    SELECT table_name AS tabla FROM information_schema.tables
    WHERE table_schema = 'condor_legacy' AND table_name LIKE 'zzbaja%'
    ORDER BY table_name`.execute(bd.db);
  expect(tablas).toHaveLength(11);
  for (const { tabla } of tablas) {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM ${sql.table(`condor_legacy.${tabla}`)}`.execute(bd.db);
    expect(Number(rows[0]?.n), tabla).toBe(0);
  }
});

it("se niega a sembrar en una base marcada como común", async () => {
  await marcarComun(bd);
  const { status, stderr } = ejecutar(bd, "seed.ts");
  expect(status).toBe(1);
  expect(stderr).toContain("marca de base común");
});
