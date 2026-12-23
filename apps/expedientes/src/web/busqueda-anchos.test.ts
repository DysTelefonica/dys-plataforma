import { describe, expect, it } from "vitest";
import { ANCHOS_INICIALES, columnasCss, moverSeparador } from "./busqueda-anchos";

describe("moverSeparador", () => {
  it("reparte el ancho entre las dos columnas contiguas sin cambiar el total", () => {
    const w = moverSeparador(ANCHOS_INICIALES, 0, 2);
    expect(w).toEqual([39, 21, 40]);
    expect(moverSeparador(w, 1, -4)).toEqual([39, 17, 44]);
  });
  it("se detiene en el mínimo: ninguna columna baja de él y el total no cambia", () => {
    expect(moverSeparador([38, 18, 44], 1, -4)).toEqual([38, 16, 46]);
    expect(moverSeparador([38, 18, 44], 0, 4)).toEqual([40, 16, 44]);
    expect(moverSeparador([38, 16, 46], 1, -2)).toEqual([38, 16, 46]);
  });
});

describe("columnasCss", () => {
  it("la rejilla lleva las tres columnas con peso y dos separadores de 12 px", () => {
    expect(columnasCss([38, 22, 40])).toBe(
      "minmax(0,38fr) 12px minmax(0,22fr) 12px minmax(0,40fr)",
    );
  });
});
