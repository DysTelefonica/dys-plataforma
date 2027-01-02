import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import {
  type FilaExpediente,
  type RespuestaExpedientes,
  respuestaExpedientesSchema,
} from "../../shared/expedientes";
import { TablaExpedientes } from "./TablaExpedientes";

const FILA: FilaExpediente = {
  id: 412,
  codigo: "EXP-2026-0412",
  nemotecnico: "NEMO-PRUEBA-412",
  fechaInicio: "2026-01-15T00:30:00",
  fechaFin: "2027-12-31T23:30:00",
  responsableTecnico: "Persona Prueba03",
  rac: "RAC-PRUEBA-A",
};
const VACIA: FilaExpediente = {
  id: 413,
  codigo: null,
  nemotecnico: " ",
  fechaInicio: null,
  fechaFin: null,
  responsableTecnico: null,
  rac: null,
};

const pintar = (fila: FilaExpediente) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TablaExpedientes, { filas: [fila], ocupada: false }),
    ),
  );
/** Name and value of each cell: the name is what a narrow screen shows. */
const celdas = (html: string) =>
  [...html.matchAll(/<t[hd][^>]* data-l="([^"]*)"[^>]*>(.*?)<\/t[hd]>/g)].map(([, l, c = ""]) => [
    l,
    c.replace(/<[^>]+>/g, ""),
  ]);

it("enseña las columnas del Access, con sus nombres y en su orden", () => {
  const html = pintar(FILA);
  expect(celdas(html)).toEqual([
    ["Cod. Exp", "EXP-2026-0412"],
    ["Nemotécnico", "NEMO-PRUEBA-412"],
    ["F. Inicio", "15/01/2026"],
    ["F. Fin", "31/12/2027"],
    ["Resp. Técnico", "Persona Prueba03"],
    ["RAC Asignado", "RAC-PRUEBA-A"],
  ]);
  const cabeceras = [...html.matchAll(/<th scope="col">(.*?)<\/th>/g)].map(([, c]) => c);
  expect(cabeceras).toEqual(celdas(html).map(([l]) => l));
});

it("lo que falta dice «N/A», también las fechas", () => {
  expect(celdas(pintar(VACIA)).map(([, valor]) => valor)).toEqual(Array(6).fill("N/A"));
});

it("el código enlaza con la ficha y dice de qué expediente es, aunque falte", () => {
  expect(pintar(FILA)).toContain('href="/expedientes/412"');
  expect(pintar(FILA)).toContain('aria-label="EXP-2026-0412, expediente 412"');
  expect(pintar(VACIA)).toContain('aria-label="N/A, expediente 413"');
});

it("lo guardado sale como texto, nunca como HTML", () => {
  expect(pintar({ ...FILA, nemotecnico: "<b>x</b>" })).toContain("&lt;b&gt;x&lt;/b&gt;");
});

it("la respuesta admite lo que la base permite guardar", () => {
  const respuesta: RespuestaExpedientes = { filas: [FILA, VACIA], total: 2 };
  expect(respuestaExpedientesSchema.parse(respuesta)).toEqual(respuesta);
});
