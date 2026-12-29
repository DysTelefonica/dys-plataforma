import { describe, expect, it } from "vitest";
import { meSchema } from "./me-schema";

const base = {
  id: "101",
  name: "Persona Prueba01",
  adminGeneral: false,
  permisosPorAplicacion: {},
  aplicaciones: [{ clave: "alfa", nombre: "Alfa", repositorio: "org-ejemplo/repo-alfa" }],
};

describe("meSchema: datosReales", () => {
  it("un valor que falta cuenta como falso (se avisará)", () => {
    expect(meSchema.parse(base).datosReales).toBe(false);
  });

  it("respeta verdadero y falso", () => {
    expect(meSchema.parse({ ...base, datosReales: true }).datosReales).toBe(true);
    expect(meSchema.parse({ ...base, datosReales: false }).datosReales).toBe(false);
  });

  it("rechaza un valor que no es booleano", () => {
    expect(meSchema.safeParse({ ...base, datosReales: "sí" }).success).toBe(false);
  });
});

describe("meSchema: aplicaciones", () => {
  it("cada aplicación trae su repositorio", () => {
    expect(meSchema.parse(base).aplicaciones).toEqual([
      { clave: "alfa", nombre: "Alfa", repositorio: "org-ejemplo/repo-alfa" },
    ]);
    const sin = { ...base, aplicaciones: [{ clave: "alfa", nombre: "Alfa" }] };
    expect(meSchema.safeParse(sin).success).toBe(false);
  });

  it("exige el identificador opaco id", () => {
    const { id: _id, ...sinId } = base;
    expect(meSchema.safeParse(sinId).success).toBe(false);
  });
});
