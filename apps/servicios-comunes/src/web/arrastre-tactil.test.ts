import { describe, expect, it } from "vitest";
import {
  esDesplazamiento,
  TOLERANCIA_PX,
  VELOCIDAD_MAXIMA,
  velocidadBorde,
  ZONA_BORDE_PX,
} from "./arrastre-tactil";

describe("esDesplazamiento", () => {
  it("un dedo casi quieto no es un desplazamiento; uno que se mueve, sí, en cualquier dirección", () => {
    expect(esDesplazamiento(0, 0)).toBe(false);
    expect(esDesplazamiento(TOLERANCIA_PX - 1, 0)).toBe(false);
    expect(esDesplazamiento(0, -(TOLERANCIA_PX + 1))).toBe(true);
    expect(esDesplazamiento(TOLERANCIA_PX, TOLERANCIA_PX)).toBe(true);
  });
});

describe("velocidadBorde", () => {
  const [inicio, fin] = [100, 500];
  it("en el centro no se desplaza", () => {
    expect(velocidadBorde(300, inicio, fin)).toBe(0);
    expect(velocidadBorde(inicio + ZONA_BORDE_PX, inicio, fin)).toBe(0);
  });
  it("cerca de un borde va hacia él, más rápido cuanto más cerca", () => {
    const lejos = velocidadBorde(inicio + ZONA_BORDE_PX - 10, inicio, fin);
    const cerca = velocidadBorde(inicio + 5, inicio, fin);
    expect(lejos).toBeLessThan(0);
    expect(cerca).toBeLessThan(lejos);
    const cercaDelFin = velocidadBorde(fin - 5, inicio, fin);
    expect(cercaDelFin).toBeGreaterThan(velocidadBorde(fin - 30, inicio, fin));
    expect(cercaDelFin).toBeGreaterThan(0);
  });
  it("nunca pasa de la velocidad máxima, ni con el dedo fuera del borde", () => {
    expect(velocidadBorde(inicio, inicio, fin)).toBe(-VELOCIDAD_MAXIMA);
    expect(velocidadBorde(fin + 80, inicio, fin)).toBe(VELOCIDAD_MAXIMA);
    expect(velocidadBorde(inicio - 80, inicio, fin)).toBe(-VELOCIDAD_MAXIMA);
  });
});
