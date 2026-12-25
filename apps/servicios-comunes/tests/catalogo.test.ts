import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Catalogo, catalogoSchema } from "../src/shared/catalogo.js";

const CARPETA = new URL("../catalogo/", import.meta.url);
const leer = (fichero: string) =>
  JSON.parse(readFileSync(new URL(fichero, CARPETA), "utf8")) as Catalogo;

const expedientes = () => leer("expedientes.json");

describe("catálogos publicados", () => {
  it.each(readdirSync(CARPETA))(
    "%s cumple el esquema y se llama como su aplicación",
    (fichero: string) => {
      const catalogo = catalogoSchema.parse(leer(fichero));
      expect(`${catalogo.app}.json`).toBe(fichero);
    },
  );

  it("el de Expedientes tiene sus 143 funciones, cada una con su identificador", () => {
    const ids = expedientes().funciones.map((f) => f.id);
    expect(ids).toHaveLength(143);
    expect(new Set(ids).size).toBe(143);
  });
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
    const catalogo = expedientes();
    romper(catalogo);
    expect(catalogoSchema.safeParse(catalogo).success).toBe(false);
  });
});
