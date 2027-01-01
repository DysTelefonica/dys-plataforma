import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { FilaSolicitud } from "../../shared/solicitudes";
import { TablaSolicitudes } from "./TablaSolicitudes";

const FILA: FilaSolicitud = {
  id: 1,
  idExpediente: 2,
  estado: "REVISIÓN",
  tipo: "PC_SUB",
  tipoNombre: "Propuesta de Cambio de subcontratista",
  codigo: "PCSUB-2026-0031",
  nemotecnico: "NEMO-PRUEBA-412",
  responsableTecnico: "Persona Prueba03",
  responsableCalidad: "Persona Prueba02",
};

const pintar = (cambios: Partial<FilaSolicitud> = {}) =>
  renderToStaticMarkup(
    createElement(TablaSolicitudes, { filas: [{ ...FILA, ...cambios }], ocupada: false }),
  );
const celdas = (html: string) =>
  [...html.matchAll(/<t[hd] (?:scope="row"|data-l)[^>]*>(.*?)<\/t[hd]>/g)].map(([, c = ""]) =>
    c.replace(/<[^>]+>/g, ""),
  );

it("enseña las columnas del listado, con el nombre del tipo", () => {
  expect(celdas(pintar())).toEqual([
    "PCSUB-2026-0031",
    "REVISIÓN",
    "Propuesta de Cambio de subcontratista",
    "NEMO-PRUEBA-412",
    "Persona Prueba03",
    "Persona Prueba02",
  ]);
});

it("pone «N/A» en lo que falta y «Desconocido» en un estado sin nombre", () => {
  const vacia = {
    estado: " ",
    nemotecnico: null,
    responsableTecnico: "",
    responsableCalidad: null,
  };
  expect(celdas(pintar(vacia))).toEqual([
    "PCSUB-2026-0031",
    "Desconocido",
    "Propuesta de Cambio de subcontratista",
    "N/A",
    "N/A",
    "N/A",
  ]);
});

it("lo guardado sale como texto, nunca como HTML", () => {
  expect(pintar({ nemotecnico: "<b>x</b>" })).toContain("&lt;b&gt;x&lt;/b&gt;");
});
