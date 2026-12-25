import { describe, expect, it } from "vitest";
import { type Catalogo, catalogoSchema } from "../src/shared/catalogo.js";
import { inventado } from "./catalogo-inventado.js";

it("el catálogo inventado cumple el esquema", () => {
  expect(catalogoSchema.safeParse(inventado("alfa")).success).toBe(true);
});

describe("lo que el esquema no admite", () => {
  it.each<[string, (c: Catalogo) => void]>([
    [
      "un campo de más en una función",
      (c) => Object.assign(c.funciones[0] as object, { criterio: "x" }),
    ],
    ["un campo de más en la raíz", (c) => Object.assign(c, { excluidas: [] })],
    [
      "un identificador repetido",
      (c) => void c.funciones.push({ ...(c.funciones[0] as Catalogo["funciones"][0]) }),
    ],
    ["un área que no existe", (c) => Object.assign(c.funciones[0] as object, { area: "otra" })],
    ["un texto vacío", (c) => Object.assign(c.funciones[0] as object, { descripcion: "" })],
  ])("%s", (_caso, romper) => {
    const catalogo = inventado("alfa");
    romper(catalogo);
    expect(catalogoSchema.safeParse(catalogo).success).toBe(false);
  });
});
