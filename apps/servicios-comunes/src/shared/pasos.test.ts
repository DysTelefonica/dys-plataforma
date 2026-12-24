import { describe, expect, it } from "vitest";
import { buscarPaso, PASOS } from "./pasos.js";
import { COLUMNAS } from "./tablero.js";

describe("pasos entre columnas (tabla compartida)", () => {
  it("son estos y solo estos: de qué columna a cuál, por qué vía y con qué permiso", () => {
    expect(PASOS.map((p) => `${p.via}:${p.de}>${p.a}:${p.accion}`)).toEqual([
      "planificar:backlog>planificada:planificar",
      "descartar:backlog>descartada:descartar",
      "issue:planificada>desarrollo:vincular",
      "issue:rechazada>desarrollo:vincular",
      "mover:desarrollo>prueba:mover",
      "ficha:prueba>aprobada:enviarFicha",
      "ficha:prueba>rechazada:enviarFicha",
    ]);
  });

  it("buscarPaso encuentra el paso por vía y columnas, y nada más", () => {
    expect(buscarPaso("planificar", "backlog", "planificada")?.accion).toBe("planificar");
    expect(buscarPaso("ficha", "prueba")?.de).toBe("prueba");
    expect(buscarPaso("planificar", "backlog", "desarrollo")).toBeUndefined();
    expect(buscarPaso("mover", "backlog", "prueba")).toBeUndefined();
  });

  it("las columnas de los pasos existen", () => {
    for (const p of PASOS) {
      expect(COLUMNAS).toContain(p.de);
      expect(COLUMNAS).toContain(p.a);
    }
  });
});
