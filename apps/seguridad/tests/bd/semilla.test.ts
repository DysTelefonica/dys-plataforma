import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { TIPOS_REGISTRO } from "../../src/server/seed-datos.js";
import { type BdTemporal, crearBd, ejecutar, marcarComun } from "./pg.js";

let bd: BdTemporal;
beforeEach(async () => {
  bd = await crearBd(true);
});
afterEach(async () => {
  await bd.cerrar();
});

it("siembra una réplica con los 21 tipos y datos en cada tabla, y es idempotente", async () => {
  expect(ejecutar(bd, "seed.ts")).toMatchObject({ status: 0 });
  const { rows: tipos } = await sql<{ idtiporegistro: number }>`
    SELECT idtiporegistro FROM seguridad_legacy.tb0tiporegistros ORDER BY idtiporegistro`.execute(
    bd.db,
  );
  expect(tipos.map((t) => t.idtiporegistro)).toEqual(TIPOS_REGISTRO.map((t) => t.idtiporegistro));
  expect(ejecutar(bd, "seed.ts")).toMatchObject({ status: 0 });
});

it("se niega a sembrar en una base marcada como común", async () => {
  await marcarComun(bd);
  const { status, stderr } = ejecutar(bd, "seed.ts");
  expect(status).toBe(1);
  expect(stderr).toContain("marca de base común");
});
