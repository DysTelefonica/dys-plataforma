import { describe, expect, it } from "vitest";
import { accionesDe, etiquetaE2e, refiltraTrasE2e } from "./busqueda-acciones";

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

  it("Detalle, Cambiar Tipo, Enlazar a E2E, Eliminar y Excel están operativos; las demás que escriben llevan «Próximamente»", () => {
    const acciones = accionesDe("am", tramita);
    expect(acciones.filter((a) => a.operativa).map((a) => a.id)).toEqual([
      "detalle",
      "cambiar-tipo",
      "enlazar-e2e",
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

describe("Enlazar a E2E: título y refresco por lista (Form_FormExpedientesGestion.cls:3737-3760, :3846-3930)", () => {
  it("AM y Basados: «Enlazar a E2E» / «Desvincular de E2E»; Lotes, el título corto", () => {
    expect(etiquetaE2e("am", false)).toBe("Enlazar a E2E");
    expect(etiquetaE2e("am", true)).toBe("Desvincular de E2E");
    expect(etiquetaE2e("ba", false)).toBe("Enlazar a E2E");
    expect(etiquetaE2e("ba", true)).toBe("Desvincular de E2E");
    expect(etiquetaE2e("lo", false)).toBe("Enlazar E2E");
    expect(etiquetaE2e("lo", true)).toBe("Desvincular E2E");
  });

  it("sin fila pulsada el título es el de enlazar", () => {
    expect(etiquetaE2e("am", undefined)).toBe("Enlazar a E2E");
    expect(etiquetaE2e("lo", undefined)).toBe("Enlazar E2E");
  });

  it("AM y Lotes vuelven a filtrar al terminar; Basados no", () => {
    expect(refiltraTrasE2e("am")).toBe(true);
    expect(refiltraTrasE2e("lo")).toBe(true);
    expect(refiltraTrasE2e("ba")).toBe(false);
  });
});
