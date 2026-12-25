import { describe, expect, it } from "vitest";
import { fechaCorta } from "./fechas";

describe("fechaCorta", () => {
  it("una fecha sola no se desplaza por el huso horario", () => {
    expect(fechaCorta("2027-01-08")).toBe("8 ene 2027");
  });

  it("un instante se lleva al huso del servicio", () => {
    expect(fechaCorta("2026-12-23T23:30:00.000Z")).toBe("24 dic 2026");
  });

  it("vacío o ilegible no revienta", () => {
    expect(fechaCorta(null)).toBe("");
    expect(fechaCorta("mañana")).toBe("mañana");
  });
});
