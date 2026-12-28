import { expect, it } from "vitest";
import type { Me } from "../src/shared/auth.js";
import { puedeSeguir } from "../src/web/sesion-caducada.js";

const me = (id: number, suplantacion: Me["suplantacion"] = null): Me => ({
  ahora: "2030-03-01T10:00:00.000Z",
  usuario: { id, email: `p${id}@ejemplo.invalid`, nombre: `Persona ${id}`, cargo: "" },
  esAdmin: false,
  tokens: false,
  entornoPruebas: true,
  aplicaciones: [],
  otrasAplicaciones: [],
  suplantacion,
});
const viendo: Me["suplantacion"] = {
  actor: { id: 1, nombre: "Persona 1" },
  sujeto: { id: 2, nombre: "Persona 2" },
  motivo: "Comprobar",
  finPrevisto: "2030-03-01T10:15:00.000Z",
  modo: "ver",
};

it("solo sigue en la página la misma persona, y no si estaba viendo a otra", () => {
  expect(puedeSeguir(me(1), me(1))).toBe(true);
  expect(puedeSeguir(me(1), me(2))).toBe(false);
  expect(puedeSeguir(me(1), null)).toBe(false);
  // Quien suplantaba vuelve a entrar en su nombre: la página era de la persona vista, aunque el id coincida.
  expect(puedeSeguir(me(2, viendo), me(1))).toBe(false);
  expect(puedeSeguir(me(2, viendo), me(2))).toBe(false);
});
