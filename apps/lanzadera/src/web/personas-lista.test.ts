import { describe, expect, it } from "vitest";
import { explicacionPermisos } from "./personas-lista";

describe("explicacionPermisos", () => {
  it.each([
    [false, false, "Ahora no puede entrar: son los permisos que tendría si se reactivara."],
    [
      true,
      true,
      "Es una persona administradora global: entra en todas las aplicaciones aunque no tenga ningún permiso marcado.",
    ],
    [
      true,
      false,
      "Ahora no puede entrar; si se reactivara, entraría en todas las aplicaciones aunque no tenga ningún permiso marcado, porque es administradora global.",
    ],
    [false, true, ""],
  ])("administradora %s y activada %s", (administrador, activado, frase) => {
    const deAccess = "No tiene cuenta en la web: estos son sus permisos en la Lanzadera de Access.";
    expect(explicacionPermisos({ administrador, activado }, false)).toBe(frase);
    expect(explicacionPermisos({ administrador, activado }, true)).toBe(
      `${deAccess} ${frase}`.trim(),
    );
  });
});
