import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { CONSULTAS_HPS } from "../../src/server/seed-datos.js";
import { type BdTemporal, crearBd, ejecutar, marcarComun } from "./pg.js";

let bd: BdTemporal;
beforeEach(async () => {
  bd = await crearBd(true);
});
afterEach(async () => {
  await bd.cerrar();
});

it("siembra ambos esquemas legacy y externos con datos sintéticos, sincroniza identidades y es idempotente", async () => {
  expect(ejecutar(bd, "seed.ts")).toMatchObject({ status: 0 });
  const { rows: consultas } = await sql<{ idconsulta: number }>`
    SELECT idconsulta FROM hpst_legacy.tbconsultas ORDER BY idconsulta`.execute(bd.db);
  expect(consultas.map((c) => c.idconsulta)).toEqual(CONSULTAS_HPS.map((c) => c.idconsulta));

  const { rows: solicitudes } = await sql<{ idsolicitud: number }>`
    SELECT idsolicitud FROM solicitudes_hps_legacy.tbsolicitudes ORDER BY idsolicitud`.execute(
    bd.db,
  );
  expect(solicitudes.map((s) => s.idsolicitud)).toEqual([41, 42, 43]);

  // Sequence for tbusuarios.id must stay above max(tbusuarios, tbusuarioshistoricos) to prevent collisions.
  const { rows: seq } = await sql<{ last_value: string }>`
    SELECT last_value FROM hpst_legacy.tbusuarios_id_seq`.execute(bd.db);
  expect(Number(seq[0]?.last_value)).toBeGreaterThanOrEqual(502);

  // Idempotent second run.
  expect(ejecutar(bd, "seed.ts")).toMatchObject({ status: 0 });
});

it("se niega a sembrar en una base marcada como común", async () => {
  await marcarComun(bd);
  const { status, stderr } = ejecutar(bd, "seed.ts");
  expect(status).toBe(1);
  expect(stderr).toContain("marca de base común");
});
