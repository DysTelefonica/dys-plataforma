import { describe, expect, it } from "vitest";
import { ESTADO_TEXTO, ESTADOS_TITULO } from "../shared/estados";
import { estadoClase, estadoTexto } from "./etiquetas";

describe("estados del legacy (ColEstadosTitulo)", () => {
  it("son los diez títulos que guarda tbexpedientes.estado", () => {
    expect([...ESTADOS_TITULO]).toEqual([
      "PreOferta",
      "Oferta",
      "Adjudicada",
      "Ejecución",
      "Garantía",
      "Cerrado",
      "Desestimado",
      "Perdido",
      "NoAPlica",
      "Desconocido",
    ]);
  });

  it("todo título tiene texto y clase, y el mapa no tiene claves de más", () => {
    expect(Object.keys(ESTADO_TEXTO).sort()).toEqual([...ESTADOS_TITULO].sort());
    for (const t of ESTADOS_TITULO) {
      expect(ESTADO_TEXTO[t], t).toBeTruthy();
      expect(estadoClase(t), t).not.toBe("");
    }
  });

  it.each([
    ["PreOferta", "Preoferta"],
    ["Oferta", "Oferta"],
    ["Adjudicada", "Adjudicada"],
    ["Ejecución", "En ejecución"],
    ["Garantía", "En garantía"],
    ["Cerrado", "Cerrado"],
    ["Desestimado", "Desestimado"],
    ["Perdido", "Perdido"],
    ["NoAPlica", "No aplica"],
    ["Desconocido", "Desconocido"],
  ])("%s se muestra como «%s»", (titulo, texto) => {
    expect(estadoTexto(titulo)).toBe(texto);
  });

  it("sin estado (NULL) se muestra una raya, y un valor ajeno se muestra tal cual", () => {
    expect(estadoTexto(null)).toBe("—");
    expect(estadoTexto("Otro")).toBe("Otro");
  });

  it("las clases de color van por el valor real", () => {
    expect(estadoClase("Ejecución")).toBe("grn");
    expect(estadoClase("Garantía")).toBe("gry");
    expect(estadoClase("PreOferta")).toBe("blu");
    expect(estadoClase("Desconocido")).toBe("red");
    expect(estadoClase("EnEjecucion")).toBe("gry");
  });
});
