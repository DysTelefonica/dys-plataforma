import { describe, expect, it } from "vitest";
import { esTramitador, type Perfil, permisoDe } from "../src/shared/perfil.js";

describe("permisoDe / esTramitador", () => {
  it.each<[Perfil, "Tramitador" | "Técnico"]>([
    ["Tramitación", "Tramitador"],
    ["Responsable", "Tramitador"],
    ["Consulta", "Técnico"],
  ])("el perfil %s tiene el permiso %s", (perfil, permiso) => {
    expect(permisoDe(perfil)).toBe(permiso);
    expect(esTramitador(perfil)).toBe(permiso === "Tramitador");
  });
});
