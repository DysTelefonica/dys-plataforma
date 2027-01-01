import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { type FichaExpediente, fichaExpedienteSchema } from "../../shared/expedientes";
import { DatosExpediente } from "./DatosExpediente";

const EXPEDIENTE: FichaExpediente = {
  id: 412,
  titulo: "Suministro de prueba\nSegunda línea",
  nemotecnico: "NEMO-PRUEBA-412",
  codigo: "EXP-2026-0412",
  codigoLargo: "EXP-LARGO-0412",
  codigoActividad: "ACT-PRUEBA-1",
  contratistas: ["SUM-A", "SUM-B"],
  subcontratistas: ["SUB-C"],
  responsableTecnico: "Persona Prueba03",
  responsableCalidad: "Persona Prueba09",
  rac: "RAC-PRUEBA-A",
  fechaInicio: "2026-01-15T00:30:00",
  fechaFin: "2027-12-31T00:00:00",
  fechaFinGarantia: "2029-12-31T23:30:00",
};

const pintar = (cambios: Partial<FichaExpediente> = {}) =>
  renderToStaticMarkup(
    createElement(DatosExpediente, {
      expediente: fichaExpedienteSchema.parse({ ...EXPEDIENTE, ...cambios }),
    }),
  );
const campos = (html: string) =>
  [...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/gs)].map(([, nombre, valor]) => [
    nombre,
    valor,
  ]);

it("enseña los campos de la ficha del Access, con sus nombres y en su orden", () => {
  expect(campos(pintar())).toEqual([
    ["Título", "Suministro de prueba\nSegunda línea"],
    ["Nemotec.", "NEMO-PRUEBA-412"],
    ["CodExp", "EXP-2026-0412"],
    ["Cod. Exp Largo", "EXP-LARGO-0412"],
    ["Cod. Actividad", "ACT-PRUEBA-1"],
    ["Contratistas", "SUM-A | SUM-B"],
    ["Subcontratistas", "SUB-C"],
    ["R. Técnico", "Persona Prueba03"],
    ["R. Calidad", "Persona Prueba09"],
    ["RAC", "RAC-PRUEBA-A"],
    ["F. inicio contrato", "15/01/2026"],
    ["F. fin contrato", "31/12/2027"],
    ["F. fin garantía", "31/12/2029"],
  ]);
});

it("lo que falta dice «N/A»", () => {
  const vacio = pintar({
    titulo: null,
    nemotecnico: " ",
    codigo: null,
    codigoLargo: "",
    codigoActividad: null,
    contratistas: [],
    subcontratistas: [],
    responsableTecnico: null,
    responsableCalidad: null,
    rac: null,
    fechaInicio: null,
    fechaFin: null,
    fechaFinGarantia: null,
  });
  expect(campos(vacio).map(([, valor]) => valor)).toEqual(Array(13).fill("N/A"));
});

it("lo guardado sale como texto, con sus saltos de línea", () => {
  const html = pintar({ titulo: "<b>x</b>\ny" });
  expect(html).toContain("&lt;b&gt;x&lt;/b&gt;\ny");
  expect(html).toContain("sol-texto");
});
