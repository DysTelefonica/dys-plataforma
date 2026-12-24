import { describe, expect, it } from "vitest";
import {
  ALTO_CABECERA,
  ALTO_FILA,
  codExpDe,
  criteriosActivos,
  desplazamientoPara,
  escribirCriterios,
  filasVisibles,
  leerCriterios,
  miles,
  moverSeleccion,
  sinCriterio,
  ventana,
} from "./busqueda-tecnica";

describe("criterios en la dirección", () => {
  it("lee solo los cinco criterios y sin blancos", () => {
    const params = new URLSearchParams(
      "q=%20sistemas%20&estado=Ejecuci%C3%B3n&codexp=&miembro=Persona%201&empresa=A%7CB&otro=1",
    );
    expect(leerCriterios(params)).toEqual({
      q: "sistemas",
      estado: "Ejecución",
      miembro: "Persona 1",
      empresa: "A|B",
    });
    expect(leerCriterios(new URLSearchParams())).toEqual({});
  });

  it("escribe en el orden del formulario y omite «Todos»", () => {
    const params = escribirCriterios({ empresa: "A|B", q: "x", estado: " ", codexp: "26/01" });
    expect(params.toString()).toBe("q=x&codexp=26%2F01&empresa=A%7CB");
    expect(escribirCriterios({}).toString()).toBe("");
  });

  it("leer y escribir son inversos", () => {
    const criterios = {
      q: "marco",
      estado: "NoAPlica",
      codexp: "26/01",
      miembro: "Persona 1",
      empresa: "A",
    };
    expect(leerCriterios(escribirCriterios(criterios))).toEqual(criterios);
  });

  it("los activos son los chips: la palabra clave entre comillas y el estado con su texto", () => {
    expect(criteriosActivos({ q: "marco", estado: "Ejecución", empresa: "A|B" })).toEqual([
      { clave: "q", etiqueta: "Palabra clave", valor: "«marco»" },
      { clave: "estado", etiqueta: "Estado", valor: "En ejecución" },
      { clave: "empresa", etiqueta: "Empresa", valor: "A|B" },
    ]);
    expect(criteriosActivos({})).toEqual([]);
  });

  it("«Ver Todos» de un campo quita solo ese criterio", () => {
    expect(sinCriterio({ q: "a", estado: "Oferta" }, "q")).toEqual({ estado: "Oferta" });
  });

  it("el Nº Exp escrito vale si es igual (sin mayúsculas) a uno de la lista", () => {
    const codigos = ["26/01", "Ab-02"];
    expect(codExpDe(" ab-02 ", codigos)).toBe("Ab-02");
    expect(codExpDe("26/0", codigos)).toBeUndefined();
    expect(codExpDe("", codigos)).toBeUndefined();
  });
});

describe("lista virtualizada", () => {
  it("pinta solo la ventana visible más un margen, sin salirse de la lista", () => {
    expect(ventana(2381, 0, 400)).toEqual({ desde: 0, hasta: 12 + 8 });
    const v = ventana(2381, 1000 * ALTO_FILA, 400);
    expect(v.desde).toBe(1000 - 8);
    expect(v.hasta - v.desde).toBeLessThan(40);
    expect(ventana(5, 0, 900)).toEqual({ desde: 0, hasta: 5 });
    expect(ventana(0, 0, 900)).toEqual({ desde: 0, hasta: 0 });
    expect(ventana(2381, 2381 * ALTO_FILA, 400).hasta).toBe(2381);
  });

  it("calcula las filas que se ven y no hay nada que ver sin filas", () => {
    expect(filasVisibles(0, 0, 400)).toBeNull();
    expect(filasVisibles(2381, 0, 400)).toEqual({ primera: 1, ultima: 11 });
    expect(filasVisibles(2381, 100 * ALTO_FILA, 400)).toEqual({ primera: 101, ultima: 111 });
    expect(filasVisibles(3, 0, 900)).toEqual({ primera: 1, ultima: 3 });
  });

  it("desplaza lo mínimo para dejar la fila a la vista", () => {
    const alto = 400;
    const visible = alto - ALTO_CABECERA;
    expect(desplazamientoPara(5, 0, alto)).toBe(0);
    expect(desplazamientoPara(40, 0, alto)).toBe(41 * ALTO_FILA - visible);
    expect(desplazamientoPara(2, 10 * ALTO_FILA, alto)).toBe(2 * ALTO_FILA);
    const centrada = desplazamientoPara(100, 0, alto, true);
    expect(centrada).toBeLessThanOrEqual(100 * ALTO_FILA);
    expect(centrada + visible).toBeGreaterThan(101 * ALTO_FILA);
    expect(desplazamientoPara(0, 0, alto, true)).toBe(0);
  });

  it("las teclas mueven la selección dentro de los límites", () => {
    expect(moverSeleccion("ArrowDown", -1, 10, 5)).toBe(0);
    expect(moverSeleccion("ArrowDown", 3, 10, 5)).toBe(4);
    expect(moverSeleccion("ArrowDown", 9, 10, 5)).toBe(9);
    expect(moverSeleccion("ArrowUp", 3, 10, 5)).toBe(2);
    expect(moverSeleccion("ArrowUp", 0, 10, 5)).toBe(0);
    expect(moverSeleccion("ArrowUp", -1, 10, 5)).toBe(0);
    expect(moverSeleccion("PageDown", 2, 10, 5)).toBe(7);
    expect(moverSeleccion("PageDown", 8, 10, 5)).toBe(9);
    expect(moverSeleccion("PageUp", 2, 10, 5)).toBe(0);
    expect(moverSeleccion("Home", 6, 10, 5)).toBe(0);
    expect(moverSeleccion("End", 2, 10, 5)).toBe(9);
    expect(moverSeleccion("Enter", 2, 10, 5)).toBeNull();
    expect(moverSeleccion("ArrowDown", -1, 0, 5)).toBeNull();
  });

  it("los miles con punto, como el contador del legacy en castellano", () => {
    expect(miles(2381)).toBe("2.381");
    expect(miles(0)).toBe("0");
  });
});
