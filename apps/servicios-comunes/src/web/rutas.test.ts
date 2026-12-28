import { describe, expect, it } from "vitest";
import { aplicacionDeLaDireccion } from "./aplicacionElegida";
import { leerRuta } from "./catalogo-ruta";
import { esRutaAyuda, RUTAS, rutaDePantalla } from "./rutas";

const BASE = "/desarrollo/";

/** Quién lee cada dirección: el tablero, el catálogo con o sin resultados, la ayuda. */
function quienLee(ruta: string): string {
  const camino = `${BASE}${ruta.replace(/^\//, "").replace(":clave", "licencias")}`;
  if (esRutaAyuda(camino, BASE)) return "ayuda";
  const catalogo = leerRuta(camino, BASE);
  if (catalogo)
    return catalogo.resultados ? "resultados" : catalogo.clave ? "catalogo-app" : "catalogo";
  return aplicacionDeLaDireccion(camino, BASE) ? "tareas-app" : "tablero";
}

describe("direcciones de la web", () => {
  it("cada ruta de la lista la lee su función, y ninguna pantalla se confunde con otra", () => {
    const lectores = RUTAS.map(quienLee);
    expect(lectores).toEqual([
      "tablero",
      "tareas-app",
      "catalogo",
      "catalogo-app",
      "resultados",
      "ayuda",
    ]);
    expect(new Set(lectores).size).toBe(RUTAS.length);
  });

  it("la ayuda cuelga de la base y no se confunde con otras direcciones", () => {
    expect(esRutaAyuda("/desarrollo/ayuda", BASE)).toBe(true);
    expect(esRutaAyuda("/desarrollo/ayuda/", BASE)).toBe(true);
    expect(esRutaAyuda("/desarrollo/", BASE)).toBe(false);
    expect(esRutaAyuda("/desarrollo/ayudas", BASE)).toBe(false);
    expect(esRutaAyuda("/desarrollo/ayuda/otra", BASE)).toBe(false);
    expect(esRutaAyuda("/ayuda", BASE)).toBe(false);
  });

  it("la ruta de cada pantalla vuelve a ser la de la lista, leída por las mismas funciones", () => {
    for (const ruta of RUTAS) {
      const concreta = ruta.replace(":clave", "licencias");
      const camino = `${BASE}${concreta.replace(/^\//, "")}`;
      const aplicacion = aplicacionDeLaDireccion(camino, BASE);
      const pantalla = {
        ayuda: esRutaAyuda(camino, BASE),
        catalogo: leerRuta(camino, BASE),
        aplicacion,
      };
      expect(rutaDePantalla(pantalla), ruta).toBe(concreta);
    }
  });
});
