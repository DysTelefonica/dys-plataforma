import { describe, expect, it } from "vitest";
import {
  claseEstadoCola,
  estadoAcciones,
  fechaE2e,
  fechaHoraE2e,
  generadoEl,
  nombreDescarga,
  resumenAhora,
  resumenAyer,
  textoConfirmarDesvincular,
  textoContadorEnlaces,
  textoEspera,
  textoHijos,
} from "./gestor-e2e";

const activo = { fechaBaja: null };
const baja = { fechaBaja: "2026-09-30 15:48:07" };

describe("fechas del Gestor E2E", () => {
  it("da fecha y fecha con hora en el formato del legacy y un guion largo si no hay dato", () => {
    expect(fechaE2e("2026-12-15 08:12:40")).toBe("15/12/2026");
    expect(fechaHoraE2e("2026-12-19 10:09:51")).toBe("19/12/2026 10:09:51");
    expect(fechaE2e(null)).toBeNull();
    expect(fechaHoraE2e(null)).toBeNull();
  });

  it("«Generado el …» separa la fecha y la hora", () => {
    expect(generadoEl("2026-12-19 10:15:42")).toBe("Generado el 19/12/2026 a las 10:15:42");
  });
});

describe("textos del Gestor E2E", () => {
  it("concuerda el singular y el plural", () => {
    expect(textoContadorEnlaces(0)).toBe("0 enlaces");
    expect(textoContadorEnlaces(1)).toBe("1 enlace");
    expect(textoContadorEnlaces(10)).toBe("10 enlaces");
    expect(textoHijos(0)).toBe("Familia: 0 hijos");
    expect(textoHijos(1)).toBe("Familia: 1 hijo");
    expect(textoHijos(6)).toBe("Familia: 6 hijos");
  });

  it("la confirmación de Desvincular dice cuántos expedientes se desvinculan y el motivo", () => {
    expect(textoConfirmarDesvincular("AM-2026-014", 6)).toBe(
      "¿Desvincular «AM-2026-014» y toda su familia (6 expedientes) de E2E? Se les dará de baja con el motivo «Baja desde form de Gestión».",
    );
    expect(textoConfirmarDesvincular(null, 1)).toBe(
      "¿Desvincular el expediente y toda su familia (1 expediente) de E2E? Se le dará de baja con el motivo «Baja desde form de Gestión».",
    );
  });
});

describe("estadoAcciones", () => {
  it("sin selección, todo desactivado con su motivo", () => {
    expect(estadoAcciones({ verComo: false, fila: null, familia: undefined })).toEqual({
      desvincular: false,
      exportar: false,
      json: false,
      motivo: "Seleccione un enlace de la lista para actuar sobre él.",
      icono: "info",
    });
  });

  it("un enlace activo habilita las tres acciones y cuenta la familia", () => {
    const e = estadoAcciones({
      verComo: false,
      fila: activo,
      familia: { miembros: 7, enlazados: 6 },
    });
    expect([e.desvincular, e.exportar, e.json]).toEqual([true, true, true]);
    expect(e.motivo).toBe(
      "Actúan sobre la familia completa: 7 expedientes (la raíz y toda su descendencia).",
    );
  });

  it("un enlace dado de baja solo permite Generar JSON", () => {
    const e = estadoAcciones({ verComo: false, fila: baja, familia: undefined });
    expect([e.desvincular, e.exportar, e.json]).toEqual([false, false, true]);
    expect(e.motivo).toBe(
      "Este enlace está dado de baja desde el 30/09/2026: solo puede generarse su JSON.",
    );
  });

  it("«Ver como» desactiva todo, aunque haya selección, y lo explica", () => {
    const e = estadoAcciones({ verComo: true, fila: activo, familia: undefined });
    expect([e.desvincular, e.exportar, e.json]).toEqual([false, false, false]);
    expect(e.motivo).toBe("«Ver como» es de solo lectura: las acciones están desactivadas.");
    expect(e.icono).toBe("eye");
  });
});

describe("cola", () => {
  it("colorea los estados reales de la cola", () => {
    expect(claseEstadoCola("Pendiente")).toBe("b-amb");
    expect(claseEstadoCola("Enviado")).toBe("b-grn");
    expect(claseEstadoCola("Error")).toBe("b-red");
    expect(claseEstadoCola("Procesado")).toBe("b-grn");
    expect(claseEstadoCola("Fallido")).toBe("b-red");
    expect(claseEstadoCola("Otro")).toBe("b-gry");
  });

  it("dice cuánto lleva esperando la fila pendiente más antigua y, sin pendientes, nada", () => {
    expect(textoEspera(null)).toBeNull();
    for (const [minutos, tiempo] of [
      [0, "menos de 1 min"],
      [1, "1 min"],
      [59, "59 min"],
      [60, "1 h"],
      [135, "2 h 15 min"],
      [1439, "23 h 59 min"],
      [1440, "1 día"],
      [1499, "1 día"],
      [2 * 1440 + 185, "2 días y 3 h"],
    ] as const) {
      expect(textoEspera(minutos)).toBe(
        `La fila pendiente más antigua espera desde hace ${tiempo}.`,
      );
    }
  });

  it("resume AHORA y AYER con los contadores del servidor", () => {
    expect(resumenAhora({ total: 0, pendiente: 0, enviado: 0, error: 0, auto: 0, manual: 0 })).toBe(
      "Total encolado = 0 filas",
    );
    expect(resumenAhora({ total: 5, pendiente: 1, enviado: 3, error: 1, auto: 3, manual: 2 })).toBe(
      "Total encolado = 5 filas · Estado: Pendiente 1, Enviado 3, Error 1 · Origen: Auto 3, Manual 2",
    );
    expect(resumenAyer({ total: 0, pendientes: 0, procesadas: 0, fallidas: 0 })).toBe(
      "Total ayer = 0 filas",
    );
    expect(resumenAyer({ total: 6, pendientes: 1, procesadas: 4, fallidas: 1 })).toBe(
      "Total ayer = 6 filas (1 pendientes + 4 procesadas + 1 fallidas)",
    );
  });
});

describe("nombreDescarga", () => {
  it("toma el nombre del servidor y, si falta, uno con el id", () => {
    expect(nombreDescarga('attachment; filename="E2E_Expediente_9_20261219101542.json"', 9)).toBe(
      "E2E_Expediente_9_20261219101542.json",
    );
    expect(nombreDescarga(null, 9)).toBe("E2E_Expediente_9.json");
  });
});
