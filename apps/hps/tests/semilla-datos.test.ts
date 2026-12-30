import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { CONSULTAS_HPS, GRADOS_HPS } from "../src/server/seed-datos.js";

it("la semilla define las 9 consultas especializadas y los 4 ámbitos HPS", () => {
  expect(CONSULTAS_HPS).toHaveLength(9);
  expect(new Set(CONSULTAS_HPS.map((c) => c.idconsulta)).size).toBe(9);
  expect(new Set(GRADOS_HPS.map((g) => g.tipohps))).toEqual(
    new Set(["Nacional", "OTAN", "UE", "ESA"]),
  );
});

it("la semilla solo usa correos sintéticos (.test o .invalid) y ninguna referencia a tablas excluidas", () => {
  const codigo = readFileSync(
    join(import.meta.dirname, "..", "src", "server", "seed-datos.ts"),
    "utf8",
  );
  const correos = codigo.match(/[a-z0-9._-]+@[a-z0-9.-]+/gi) ?? [];
  expect(correos.length).toBeGreaterThan(0);
  for (const correo of correos) {
    expect(correo).toMatch(/\.(test|invalid)$/i);
  }
  expect(codigo).not.toMatch(/tbusuariosentidades|tbhpsequivalencia|zzbaja_/i);
});
