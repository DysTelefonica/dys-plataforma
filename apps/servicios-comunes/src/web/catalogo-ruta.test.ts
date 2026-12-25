import { describe, expect, it } from "vitest";
import { leerRuta, rutaCatalogo, rutaResultados } from "./catalogo-ruta";

describe("dirección del catálogo", () => {
  it.each<[string, ReturnType<typeof leerRuta>]>([
    ["/desarrollo/", null],
    ["/desarrollo/catalogo", { clave: null, resultados: false }],
    ["/desarrollo/catalogo/", { clave: null, resultados: false }],
    ["/desarrollo/catalogo/nc", { clave: "nc", resultados: false }],
    ["/desarrollo/catalogo/nc/resultados", { clave: "nc", resultados: true }],
    ["/desarrollo/catalogos", null],
    ["/desarrollo/catalogo/nc/otra", null],
    ["/desarrollo/catalogo/%2e%2e", null],
    ["/catalogo", null],
  ])("%s", (camino, esperado) => {
    expect(leerRuta(camino, "/desarrollo/")).toEqual(esperado);
  });

  it("el enlace a una aplicación se vuelve a leer igual", () => {
    expect(leerRuta(rutaCatalogo("nc", "/desarrollo/"), "/desarrollo/")).toEqual({
      clave: "nc",
      resultados: false,
    });
    expect(leerRuta(rutaResultados("nc", "/desarrollo/"), "/desarrollo/")).toEqual({
      clave: "nc",
      resultados: true,
    });
  });
});
