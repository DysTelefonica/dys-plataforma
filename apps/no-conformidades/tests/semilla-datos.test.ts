import { expect, it } from "vitest";
import { generarDatos } from "../src/server/seed-datos.js";

it("los correos de la semilla acaban en .test o .invalid", () => {
  const correos = Object.values(generarDatos("2026-03-15"))
    .flat()
    .flatMap((fila) => Object.values(fila))
    .filter((valor) => typeof valor === "string" && valor.includes("@"));
  expect(correos.length).toBeGreaterThan(0);
  for (const correo of correos) expect(correo).toMatch(/^[^@\s]+@[^@\s]+\.(?:test|invalid)$/);
});
