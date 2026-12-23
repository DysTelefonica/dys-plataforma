import { describe, expect, it } from "vitest";
import {
  cuerpoModificado,
  formularioDe,
  MODIFICADO_VACIO,
  siguienteNumero,
} from "./ficha-modificados";

describe("siguienteNumero (NModificadoCalculado)", () => {
  it("sin modificados propone 1", () => {
    expect(siguienteNumero([])).toBe("1");
  });

  it("propone el mayor número más uno, aunque haya huecos", () => {
    expect(siguienteNumero([{ numero: "1" }, { numero: "4" }, { numero: "2" }])).toBe("5");
  });

  it("ignora los números que no son numéricos o faltan; acepta la coma decimal y redondea como CLng", () => {
    expect(siguienteNumero([{ numero: "uno" }, { numero: null }, { numero: "2,5" }])).toBe("3");
    expect(siguienteNumero([{ numero: "3,5" }])).toBe("5");
    expect(siguienteNumero([{ numero: "x" }, { numero: "" }])).toBe("1");
  });
});

describe("cuerpoModificado y formularioDe", () => {
  it("el cuerpo lleva los cuatro campos tal cual, sin validar", () => {
    expect(cuerpoModificado(MODIFICADO_VACIO)).toEqual({
      numero: "",
      descripcion: "",
      firma: "",
      fin: "",
    });
    expect(
      cuerpoModificado({ numero: "2", descripcion: "Plazo", firma: "2026-05-04", fin: "" }),
    ).toEqual({ numero: "2", descripcion: "Plazo", firma: "2026-05-04", fin: "" });
  });

  it("el formulario de edición parte del modificado guardado; lo que falta queda vacío", () => {
    expect(
      formularioDe({ numero: "2", descripcion: null, firma: "2026-05-04", fin: null }),
    ).toEqual({ numero: "2", descripcion: "", firma: "2026-05-04", fin: "" });
  });
});
