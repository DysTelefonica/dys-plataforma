import { describe, expect, it } from "vitest";
import type { Resumen, ResumenApp } from "../src/shared/resumen.js";
import { ordenarPorUrgencia } from "../src/web/resumen.js";

const AHORA = "2026-12-23T09:42:00.000Z";

const fresco = (clave: string, pendientes: number, urgentes: number): ResumenApp => ({
  clave,
  estado: "fresco",
  actualizadoEn: AHORA,
  destacados: [],
  contadores: { pendientes, urgentes, etiqueta: "tareas", detalle: "" },
});

const caida = (clave: string): ResumenApp => ({
  clave,
  estado: "no_disponible",
  ultimaLectura: null,
  destacados: [],
});

const apps = (...claves: string[]) => claves.map((clave) => ({ clave }));

describe("ordenarPorUrgencia", () => {
  it("puts more urgent apps first, then more pending ones, and unavailable ones last", () => {
    const resumen: Resumen = {
      generadoEn: AHORA,
      aplicaciones: [
        caida("riesgos"),
        fresco("registros", 0, 0),
        fresco("brass", 1, 0),
        fresco("hps", 11, 3),
        fresco("expedientes", 23, 9),
      ],
    };
    const orden = ordenarPorUrgencia(
      apps("riesgos", "registros", "brass", "hps", "expedientes"),
      resumen,
    ).map((a) => a.clave);
    expect(orden).toEqual(["expedientes", "hps", "brass", "registros", "riesgos"]);
  });

  it("keeps the assigned order on ties and while the summary is loading", () => {
    const resumen: Resumen = {
      generadoEn: AHORA,
      aplicaciones: [fresco("b", 2, 0), fresco("a", 2, 0)],
    };
    expect(ordenarPorUrgencia(apps("b", "a"), resumen).map((a) => a.clave)).toEqual(["b", "a"]);
    expect(ordenarPorUrgencia(apps("c", "a", "b"), undefined).map((a) => a.clave)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  it("does not reorder the list it receives", () => {
    const lista = apps("a", "b");
    const resumen: Resumen = {
      generadoEn: AHORA,
      aplicaciones: [fresco("a", 0, 0), fresco("b", 5, 1)],
    };
    ordenarPorUrgencia(lista, resumen);
    expect(lista.map((a) => a.clave)).toEqual(["a", "b"]);
  });
});
