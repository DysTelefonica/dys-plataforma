import { describe, expect, it } from "vitest";
import {
  admitePadre,
  codigoPadre,
  fechasPadre,
  leerPadre,
  opcionesDe,
  padreElegible,
  padreObligatorio,
  textoTipoActual,
} from "./cambiar-tipo";

describe("opcionesDe (EstablecerDatos)", () => {
  it("ofrece las conversiones de cada tipo, en el orden del legacy", () => {
    expect(opcionesDe("AM")).toEqual(["lote", "basado", "independiente"]);
    expect(opcionesDe("L")).toEqual([
      "lote-de-acuerdo-marco",
      "acuerdo-marco",
      "basado",
      "independiente",
    ]);
    expect(opcionesDe("B")).toEqual(["acuerdo-marco", "lote", "independiente", "basado"]);
    expect(opcionesDe("C")).toEqual(["acuerdo-marco", "lote", "basado"]);
  });
});

describe("admitePadre (Tipo_AfterUpdate)", () => {
  it("solo Lote, Lote de AM y Basado habilitan el ID del padre", () => {
    expect(admitePadre("lote")).toBe(true);
    expect(admitePadre("lote-de-acuerdo-marco")).toBe(true);
    expect(admitePadre("basado")).toBe(true);
    expect(admitePadre("acuerdo-marco")).toBe(false);
    expect(admitePadre("independiente")).toBe(false);
    expect(admitePadre("")).toBe(false);
  });
});

describe("textoTipoActual", () => {
  const conocidos = new Map([
    [1, { tipo: "AM" as const }],
    [2, { tipo: "L" as const }],
  ]);
  it("usa los textos del legacy y distingue el basado de AM y el de lote por su padre", () => {
    expect(textoTipoActual({ tipo: "AM", padre: null }, conocidos)).toBe("Acuerdo Marco");
    expect(textoTipoActual({ tipo: "L", padre: 1 }, conocidos)).toBe("Lote");
    expect(textoTipoActual({ tipo: "C", padre: null }, conocidos)).toBe("Expediente individual");
    expect(textoTipoActual({ tipo: "B", padre: 1 }, conocidos)).toBe("Contrato Basado de AM");
    expect(textoTipoActual({ tipo: "B", padre: 2 }, conocidos)).toBe("Contrato Basado de Lote");
    expect(textoTipoActual({ tipo: "B", padre: null }, conocidos)).toBe("Contrato Basado");
  });
});

describe("leerPadre", () => {
  it("vacío = sin padre; un id entero positivo; lo demás, «no se encuentra registrado»", () => {
    expect(leerPadre("")).toEqual({ id: null });
    expect(leerPadre("  ")).toEqual({ id: null });
    expect(leerPadre(" 42 ")).toEqual({ id: 42 });
    for (const malo of ["0", "-3", "4,5", "abc", "99999999999", "2147483648"]) {
      expect(leerPadre(malo), malo).toEqual({
        error: "El IDExpediente indicado no se encuentra registrado",
      });
    }
  });
});

describe("padre opcional", () => {
  it("«Convertir a Lote» admite el padre vacío; las demás conversiones con padre lo exigen", () => {
    expect(padreObligatorio("lote")).toBe(false);
    expect(padreObligatorio("basado")).toBe(true);
    expect(padreObligatorio("lote-de-acuerdo-marco")).toBe(true);
    expect(padreObligatorio("acuerdo-marco")).toBe(false);
    expect(padreObligatorio("independiente")).toBe(false);
  });
});

describe("datos de cada candidato a padre", () => {
  it("enseña el Nº Exp. junto al código largo, y uno solo si coinciden o falta el corto", () => {
    expect(codigoPadre({ codigo: "EXP-2026-0001", codexp: "26/0001" })).toBe(
      "EXP-2026-0001 (26/0001)",
    );
    expect(codigoPadre({ codigo: "26/0001", codexp: "26/0001" })).toBe("26/0001");
    expect(codigoPadre({ codigo: "EXP-2026-0001", codexp: "" })).toBe("EXP-2026-0001");
  });
  it("enseña las tres fechas, también las que faltan", () => {
    expect(fechasPadre({ inicio: "2026-02-01", fin: null, finGarantia: "2028-12-31" })).toEqual([
      "Inicio: 01/02/2026",
      "Fin: —",
      "Fin de garantía: 31/12/2028",
    ]);
  });
});

describe("padreElegible", () => {
  it("solo un AM o un Lote", () => {
    expect(padreElegible({ tipo: "AM" })).toBe(true);
    expect(padreElegible({ tipo: "L" })).toBe(true);
    expect(padreElegible({ tipo: "B" })).toBe(false);
    expect(padreElegible({ tipo: "C" })).toBe(false);
  });
});
