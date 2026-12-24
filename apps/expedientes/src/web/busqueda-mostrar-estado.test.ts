import { describe, expect, it } from "vitest";
import {
  claveMostrarEstado,
  debeRegistrarPorDefecto,
  seGuarda,
  valorMostrado,
} from "./busqueda-mostrar-estado";

const suplantacion = (modo: "ver" | "actuar") =>
  ({
    usuario: { id: "3", nombre: "Tramitadora 01" },
    suplantacion: { modo, sujeto: { id: "3", nombre: "Tramitadora 01" } },
  }) as Parameters<typeof seGuarda>[0] & Parameters<typeof claveMostrarEstado>[0];
const propia = { usuario: { id: "17", nombre: "Administradora 01" }, suplantacion: null };

describe("«Mostrar estado» de la búsqueda", () => {
  it("el valor por defecto es Sí hasta que llega la preferencia guardada", () => {
    expect(valorMostrado(null, undefined)).toBe(true);
    expect(valorMostrado(null, false)).toBe(false);
    expect(valorMostrado(null, true)).toBe(true);
  });

  it("la elección hecha en pantalla manda sobre la guardada", () => {
    expect(valorMostrado(false, true)).toBe(false);
    expect(valorMostrado(true, false)).toBe(true);
  });

  it("solo «Ver como» no guarda", () => {
    expect(seGuarda({ suplantacion: null })).toBe(true);
    expect(seGuarda(suplantacion("actuar"))).toBe(true);
    expect(seGuarda(suplantacion("ver"))).toBe(false);
  });

  it("registra «Sí» solo cuando se sabe que no hay fila y se puede escribir", () => {
    expect(debeRegistrarPorDefecto(propia, false)).toBe(true);
    expect(debeRegistrarPorDefecto(suplantacion("actuar"), false)).toBe(true);
    expect(debeRegistrarPorDefecto(suplantacion("ver"), false)).toBe(false);
    expect(debeRegistrarPorDefecto(propia, true)).toBe(false);
    expect(debeRegistrarPorDefecto(propia, undefined)).toBe(false);
  });

  it("la clave depende del sujeto, no de quien inició sesión", () => {
    expect(claveMostrarEstado(propia)).toEqual(["mostrar-estado", "17"]);
    expect(claveMostrarEstado(suplantacion("ver"))).toEqual(["mostrar-estado", "3"]);
    expect(claveMostrarEstado(propia)).not.toEqual(claveMostrarEstado(suplantacion("ver")));
  });
});
