import { describe, expect, it } from "vitest";
import {
  NINGUN_PERMISO,
  PERMISOS,
  type PermisosAplicacion,
  permisosAplicacionSchema,
  tieneAcceso,
} from "../permisos.js";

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

describe("tieneAcceso", () => {
  const con = (...activos: (keyof PermisosAplicacion)[]): PermisosAplicacion => ({
    ...NINGUN_PERMISO,
    ...Object.fromEntries(activos.map((p) => [p, true])),
  });

  it.each([
    "EsUsuarioAdministrador",
    "EsUsuarioCalidad",
    "EsUsuarioEconomia",
    "EsUsuarioSecretaria",
    "EsUsuarioTecnico",
  ] as const)("%s da acceso, y «sin acceso» lo quita", (permiso) => {
    expect(tieneAcceso(con(permiso))).toBe(true);
    expect(tieneAcceso(con(permiso, "EsUsuarioSinAcceso"))).toBe(false);
  });

  it("no entra quien no tiene permisos o solo tiene los avisos de calidad", () => {
    expect(tieneAcceso(undefined)).toBe(false);
    expect(tieneAcceso(NINGUN_PERMISO)).toBe(false);
    expect(tieneAcceso(con("EsUsuarioCalidadAvisos"))).toBe(false);
    expect(tieneAcceso(con("EsUsuarioSinAcceso"))).toBe(false);
  });

  it("los avisos de calidad no quitan el acceso que da otro permiso", () => {
    expect(tieneAcceso(con("EsUsuarioTecnico", "EsUsuarioCalidadAvisos"))).toBe(true);
  });

  it("quien es administrador general entra siempre, también marcado «sin acceso»", () => {
    for (const permisos of [undefined, NINGUN_PERMISO, con("EsUsuarioSinAcceso")]) {
      expect(tieneAcceso(permisos, true)).toBe(true);
    }
  });
});
