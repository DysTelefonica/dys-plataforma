import { describe, expect, it } from "vitest";
import { accionesDe, destinoAlta, etiquetaE2e, refiltraTrasE2e } from "./busqueda-acciones";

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

  it("todas las acciones de la barra están operativas, también Alta y Alta Deriv.", () => {
    for (const lista of ["am", "lo", "ba"] as const) {
      expect(accionesDe(lista, tramita).filter((a) => !a.operativa)).toEqual([]);
    }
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

describe("destinoAlta (FormExpedientesGestion: Alta y Alta Deriv.)", () => {
  const am = { id: 7, tipo: "AM" as const };
  const individual = { id: 8, tipo: "C" as const };
  const lote = { id: 9, tipo: "L" as const };

  it("«Alta» en AM elige el tipo; en Lotes, un lote sin AM; en Basados no hay", () => {
    expect(destinoAlta("am", "alta", undefined)).toBe("/expedientes/nuevo");
    expect(destinoAlta("lo", "alta", undefined)).toBe("/expedientes/nuevo?tipo=lote");
    expect(destinoAlta("ba", "alta", undefined)).toBeNull();
  });

  it("«Alta Deriv.» en AM solo con un Acuerdo Marco pulsado, nunca con un individual", () => {
    expect(destinoAlta("am", "alta-derivado", am)).toBe("/expedientes/nuevo?padre=7");
    expect(destinoAlta("am", "alta-derivado", individual)).toBeNull();
    expect(destinoAlta("am", "alta-derivado", undefined)).toBeNull();
  });

  it("«Alta Deriv.» en Lotes crea el contrato basado del lote pulsado", () => {
    expect(destinoAlta("lo", "alta-derivado", lote)).toBe("/expedientes/nuevo?tipo=basado&padre=9");
    expect(destinoAlta("lo", "alta-derivado", undefined)).toBeNull();
    expect(destinoAlta("ba", "alta-derivado", lote)).toBeNull();
  });
});
