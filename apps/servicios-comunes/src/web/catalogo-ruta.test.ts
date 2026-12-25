import { describe, expect, it } from "vitest";
import { leerRuta, rutaCatalogo } from "./catalogo-ruta";

describe("dirección del catálogo", () => {
  it.each<[string, ReturnType<typeof leerRuta>]>([
    ["/desarrollo/", null],
    ["/desarrollo/catalogo", { clave: null }],
    ["/desarrollo/catalogo/", { clave: null }],
    ["/desarrollo/catalogo/nc", { clave: "nc" }],
    ["/desarrollo/catalogos", null],
    ["/desarrollo/catalogo/nc/otra", null],
    ["/desarrollo/catalogo/%2e%2e", null],
    ["/catalogo", null],
  ])("%s", (camino, esperado) => {
    expect(leerRuta(camino, "/desarrollo/")).toEqual(esperado);
  });

  it("el enlace a una aplicación se vuelve a leer igual", () => {
    expect(leerRuta(rutaCatalogo("nc", "/desarrollo/"), "/desarrollo/")).toEqual({ clave: "nc" });
  });
});
