import { expect, it } from "vitest";
import { rutaDeVuelta } from "../src/web/volver.js";

it.each([
  ["/desarrollo/", "/desarrollo/"],
  ["/desarrollo/tareas?a=1&b=%C3%B1&volver=x", "/desarrollo/tareas?a=1&b=%C3%B1&volver=x"],
  ["/desarrollo/x?u=https://otro.invalid", "/desarrollo/x?u=https://otro.invalid"],
])("vuelve a %s", (ruta, esperada) => {
  expect(rutaDeVuelta(`?volver=${ruta}`)).toBe(esperada);
});

it.each([
  "//otro.invalid",
  "///otro.invalid",
  "/\\otro.invalid",
  "\\\\otro.invalid",
  "/\t/otro.invalid",
  "\t//otro.invalid",
  "/x/..//otro.invalid",
  "/./\\otro.invalid",
  "https:otro.invalid",
  "https://otro.invalid",
  "javascript:alert(1)",
  "otro",
  "",
])("no sale del sitio con «%s»", (ruta) => {
  expect(rutaDeVuelta(`?volver=${ruta}`)).toBeNull();
});

it("sin volver, o si no va delante, no hay vuelta", () => {
  expect(rutaDeVuelta("")).toBeNull();
  expect(rutaDeVuelta("?x=1&volver=/desarrollo/")).toBeNull();
});
