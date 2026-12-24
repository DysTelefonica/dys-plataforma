import { describe, expect, it } from "vitest";
import { NINGUN_PERMISO, PERMISOS, permisosAplicacionSchema } from "../permisos.js";

describe("permisos", () => {
  it("los siete indicadores del legacy, en su orden", () => {
    expect(PERMISOS).toEqual([
      "EsUsuarioAdministrador",
      "EsUsuarioCalidad",
      "EsUsuarioEconomia",
      "EsUsuarioSecretaria",
      "EsUsuarioTecnico",
      "EsUsuarioSinAcceso",
      "EsUsuarioCalidadAvisos",
    ]);
  });

  it("NINGUN_PERMISO tiene los siete en false y el esquema los acepta", () => {
    expect(Object.keys(NINGUN_PERMISO)).toEqual([...PERMISOS]);
    expect(Object.values(NINGUN_PERMISO).every((v) => v === false)).toBe(true);
    expect(permisosAplicacionSchema.safeParse(NINGUN_PERMISO).success).toBe(true);
  });

  it("el esquema es estricto: sin sobrantes ni faltantes", () => {
    expect(Object.keys(permisosAplicacionSchema.shape)).toEqual([...PERMISOS]);
    expect(permisosAplicacionSchema.safeParse({ ...NINGUN_PERMISO, Otro: true }).success).toBe(
      false,
    );
    const { EsUsuarioCalidad: _, ...incompleto } = NINGUN_PERMISO;
    expect(permisosAplicacionSchema.safeParse(incompleto).success).toBe(false);
  });
});
