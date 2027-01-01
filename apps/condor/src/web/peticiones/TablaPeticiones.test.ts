import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import type { FilaPeticion } from "../../shared/peticiones";
import { TablaPeticiones } from "./TablaPeticiones";

const FILA: FilaPeticion = {
  id: 1,
  codigoExpediente: "EXP-2026-0412",
  nemotecnico: "NEMO-PRUEBA-412",
  subsuministrador: "SUB-C",
  tipo: "PCSUB",
  resultado: "APROBADA",
  idSolicitud: 1003,
  responsableCalidad: "Persona Prueba09",
  fechaCreacion: "2026-12-19T00:30:00",
};

const pintar = (cambios: Partial<FilaPeticion> = {}, abierta?: string) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TablaPeticiones, {
        filas: [{ ...FILA, ...cambios }],
        ocupada: false,
        consulta: "expediente=412&resultado=APROBADA",
        abierta,
      }),
    ),
  );
/** Name and value of each cell: the name is what a narrow screen shows. */
const celdas = (html: string) =>
  [...html.matchAll(/<t[hd][^>]* data-l="([^"]*)"[^>]*>(.*?)<\/t[hd]>/g)].map(([, l, c = ""]) => [
    l,
    c.replace(/<[^>]+>/g, ""),
  ]);

it("enseña las columnas del Access, con sus nombres y en su orden", () => {
  const html = pintar();
  expect(celdas(html)).toEqual([
    ["Expediente", "EXP-2026-0412"],
    ["Nemotécnico", "NEMO-PRUEBA-412"],
    ["Sub-suministrador", "SUB-C"],
    ["Tipo", "PCSUB"],
    ["Resultado", "Aprobada"],
    ["ID Solicitud", "1003"],
    ["Resp. Calidad", "Persona Prueba09"],
    ["Fecha alta", "19/12/2026"],
  ]);
  const cabeceras = [...html.matchAll(/<th scope="col">(.*?)<\/th>/g)].map(([, c]) => c);
  expect(cabeceras).toEqual(celdas(html).map(([l]) => l));
});

it("sin solicitud dice «Pendiente», y «N/A» en lo que falta", () => {
  const vacia = pintar({
    codigoExpediente: null,
    nemotecnico: " ",
    subsuministrador: null,
    idSolicitud: null,
    responsableCalidad: null,
  });
  expect(celdas(vacia).map(([, valor]) => valor)).toEqual([
    "N/A",
    "N/A",
    "N/A",
    "PCSUB",
    "Aprobada",
    "Pendiente",
    "N/A",
    "19/12/2026",
  ]);
});

it.each([
  ["RECHAZADA", "Rechazada"],
  [" aprobada ", "Aprobada"],
  ["OTRO", "OTRO"],
])("el resultado guardado «%s» se lee «%s»", (resultado, texto) => {
  expect(celdas(pintar({ resultado }))).toContainEqual(["Resultado", texto]);
});

it("lo guardado sale como texto, nunca como HTML", () => {
  expect(pintar({ nemotecnico: "<b>x</b>" })).toContain("&lt;b&gt;x&lt;/b&gt;");
});

it("el expediente enlaza con la ficha, dice de qué petición es, conserva los filtros y marca la abierta", () => {
  expect(pintar()).toContain('href="/peticiones/1?expediente=412&amp;resultado=APROBADA"');
  expect(pintar()).toContain('aria-label="EXP-2026-0412, petición 1"');
  expect(pintar({ codigoExpediente: null })).toContain('aria-label="N/A, petición 1"');
  expect(pintar()).not.toContain("aria-current");
  expect(pintar({}, "1")).toContain('aria-current="true"');
  expect(pintar({}, "11")).not.toContain("aria-current");
});
