import { describe, expect, it } from "vitest";
import { accionesDe } from "./busqueda-acciones";

const ids = (lista: "am" | "lo" | "ba", rol: { tramitador: boolean; verComo: boolean }) =>
  accionesDe(lista, rol).map((a) => a.id);

describe("accionesDe", () => {
  const tramita = { tramitador: true, verComo: false };

  it("las tramitadoras ven la barra del legacy, en su orden, con las diferencias de cada lista", () => {
    expect(ids("am", tramita)).toEqual([
      "alta",
      "alta-derivado",
      "detalle",
      "cambiar-tipo",
      "enlazar-e2e",
      "eliminar",
      "excel",
    ]);
    expect(ids("lo", tramita)).toEqual(ids("am", tramita));
    expect(ids("ba", tramita)).toEqual([
      "detalle",
      "cambiar-tipo",
      "enlazar-e2e",
      "eliminar",
      "excel",
    ]);
  });

  it("Detalle, Cambiar Tipo, Eliminar y Excel están operativos; las demás que escriben llevan «Próximamente»", () => {
    const acciones = accionesDe("am", tramita);
    expect(acciones.filter((a) => a.operativa).map((a) => a.id)).toEqual([
      "detalle",
      "cambiar-tipo",
      "eliminar",
      "excel",
    ]);
    for (const a of acciones.filter((x) => !x.operativa))
      expect(a.proximamente).toBe("Próximamente");
  });

  it.each([
    ["una persona técnica", { tramitador: false, verComo: false }],
    ["«Ver como»", { tramitador: true, verComo: true }],
  ])("%s solo ve Detalle y Excel", (_nombre, rol) => {
    expect(ids("am", rol)).toEqual(["detalle", "excel"]);
    expect(ids("lo", rol)).toEqual(["detalle", "excel"]);
    expect(ids("ba", rol)).toEqual(["detalle", "excel"]);
  });
});
