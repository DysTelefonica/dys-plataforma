import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import {
  type FilaCambio,
  type FilaError,
  respuestaCambiosSchema,
  respuestaErroresSchema,
} from "../../shared/registros";
import { DetalleRegistro } from "./DetalleRegistro";
import { CAMBIOS, ERRORES, type Linea, type Registro } from "./definiciones";
import { recortar, TablaRegistro } from "./TablaRegistro";

const LARGO = `<b>Falta</b> el ensayo.\r\n${"Observación inventada. ".repeat(50)}`;
const CAMBIO: FilaCambio = {
  id: 4,
  fecha: "2026-12-28T21:05:09",
  usuario: "Persona Prueba09",
  suplantadoPor: "Persona Prueba01",
  tabla: "tbDatosCDCA",
  registro: 1002,
  campo: "observacionesRAC",
  valorAnterior: LARGO,
  valorNuevo: "Uno",
  operacion: "DESHACER RECHAZO",
};
const ERROR: FilaError = {
  id: 3,
  fecha: "2026-12-23T09:00:00",
  usuario: "Persona Prueba09",
  suplantadoPor: "Persona Prueba01",
  modulo: "Entorno",
  procedimiento: "Leer",
  numeroError: -2147220991,
  descripcionError: LARGO,
  contexto: "Formulario",
};
const CAMBIO_VACIO = {
  ...CAMBIO,
  suplantadoPor: null,
  campo: null,
  valorAnterior: "",
  valorNuevo: null,
};
const ERROR_VACIO = {
  ...ERROR,
  usuario: null,
  suplantadoPor: "",
  procedimiento: null,
  contexto: null,
};

const sinMarcas = (html = "") => html.replace(/<[^>]+>/g, "");
const tabla = <Fila extends Linea>(registro: Registro<Fila>, fila: Fila) =>
  renderToStaticMarkup(
    createElement(TablaRegistro<Fila>, {
      registro,
      filas: [fila],
      ocupada: false,
      abrir: () => {},
    }),
  );
const celdas = (html: string) =>
  [...html.matchAll(/<t[hd][^>]* data-l="([^"]*)"[^>]*>(.*?)<\/t[hd]>/g)].map(([, l, c]) => [
    l,
    sinMarcas(c),
  ]);
const detalle = <Fila extends Linea>(registro: Registro<Fila>, fila: Fila) => {
  const html = renderToStaticMarkup(
    createElement(DetalleRegistro<Fila>, { registro, fila, alCerrar: () => {} }),
  );
  return {
    datos: [...html.matchAll(/<dt>(.*?)<\/dt><dd[^>]*>(.*?)<\/dd>/gs)].map(([, l, v]) => [l, v]),
    textos: [...html.matchAll(/<label[^>]*>(.*?)<\/label><textarea[^>]*>(.*?)<\/textarea>/gs)].map(
      ([, l, v]) => [l, v],
    ),
  };
};
const ESCAPADO = LARGO.replaceAll("<", "&lt;").replaceAll(">", "&gt;");

it("la lista de cambios tiene las columnas del Access, en su orden", () => {
  const html = tabla(CAMBIOS, CAMBIO);
  expect(celdas(html)).toEqual([
    ["Fecha y hora", "28/12/2026 21:05:09, ver el detalle"],
    ["Usuario", "Persona Prueba09"],
    ["Tabla", "tbDatosCDCA"],
    ["ID Registro", "1002"],
    ["Campo", "observacionesRAC"],
    ["Valor anterior", expect.stringMatching(/^&lt;b&gt;Falta&lt;\/b&gt; el ensayo\. Obs.*…$/)],
    ["Valor nuevo", "Uno"],
    ["Operación", "DESHACER RECHAZO"],
  ]);
  const cabeceras = [...html.matchAll(/<th scope="col">(.*?)<\/th>/g)].map(([, c]) => c);
  expect(cabeceras).toEqual(celdas(html).map(([l]) => l));
});

it("la lista de errores tiene las columnas del Access, en su orden", () => {
  expect(celdas(tabla(ERRORES, ERROR))).toEqual([
    ["Fecha y hora", "23/12/2026 09:00:00, ver el detalle"],
    ["Usuario", "Persona Prueba09"],
    ["Módulo", "Entorno"],
    ["N.º de error", "-2147220991"],
    ["Descripción", expect.stringMatching(/…$/)],
  ]);
});

it("lo que falta es «N/A» en las dos listas", () => {
  const faltan = (html: string) => celdas(html).flatMap(([l, c]) => (c === "N/A" ? [l] : []));
  expect(faltan(tabla(CAMBIOS, CAMBIO_VACIO))).toEqual(["Campo", "Valor anterior", "Valor nuevo"]);
  expect(faltan(tabla(ERRORES, ERROR_VACIO))).toEqual(["Usuario"]);
});

it("un texto largo sale en una línea y cortado, sin partir un carácter", () => {
  expect(recortar("a\r\n\tb")).toBe("a b");
  expect(recortar("x".repeat(100))).toBe("x".repeat(100));
  expect(recortar("x".repeat(101))).toBe(`${"x".repeat(100)}…`);
  expect(recortar("😀".repeat(101))).toBe(`${"😀".repeat(100)}…`);
});

it("el detalle de un cambio lo enseña todo, con los textos enteros y escapados", () => {
  expect(detalle(CAMBIOS, CAMBIO)).toEqual({
    datos: [
      ["N.º de línea", "4"],
      ["Fecha y hora", "28/12/2026 21:05:09"],
      ["Usuario", "Persona Prueba09"],
      ["Suplantado por", "Persona Prueba01"],
      ["Tabla", "tbDatosCDCA"],
      ["ID Registro", "1002"],
      ["Campo", "observacionesRAC"],
      ["Operación", "DESHACER RECHAZO"],
    ],
    textos: [
      ["Valor anterior", ESCAPADO],
      ["Valor nuevo", "Uno"],
    ],
  });
});

it("el detalle de un error añade quién suplantaba, el procedimiento y el contexto", () => {
  expect(detalle(ERRORES, ERROR)).toEqual({
    datos: [
      ["N.º de línea", "3"],
      ["Fecha y hora", "23/12/2026 09:00:00"],
      ["Usuario", "Persona Prueba09"],
      ["Suplantado por", "Persona Prueba01"],
      ["Módulo", "Entorno"],
      ["Procedimiento", "Leer"],
      ["N.º de error", "-2147220991"],
    ],
    textos: [
      ["Descripción", ESCAPADO],
      ["Contexto", "Formulario"],
    ],
  });
});

it("en el detalle, lo que falta es «N/A» y no un cuadro vacío", () => {
  const faltan = <Fila extends Linea>(registro: Registro<Fila>, fila: Fila) =>
    detalle(registro, fila).datos.flatMap(([l, v]) => (v === "N/A" ? [l] : []));
  expect(faltan(CAMBIOS, CAMBIO_VACIO)).toEqual([
    "Suplantado por",
    "Campo",
    "Valor anterior",
    "Valor nuevo",
  ]);
  expect(detalle(CAMBIOS, CAMBIO_VACIO).textos).toEqual([]);
  expect(faltan(ERRORES, ERROR_VACIO)).toEqual([
    "Usuario",
    "Suplantado por",
    "Procedimiento",
    "Contexto",
  ]);
});

it("las respuestas admiten lo que la base permite guardar: nulos, vacíos y números negativos", () => {
  const cambios = { filas: [{ ...CAMBIO_VACIO, registro: -1, usuario: "" }], total: 1 };
  expect(respuestaCambiosSchema.parse(cambios)).toEqual(cambios);
  const errores = { filas: [{ ...ERROR_VACIO, modulo: "", descripcionError: "" }], total: 1 };
  expect(respuestaErroresSchema.parse(errores)).toEqual(errores);
});
