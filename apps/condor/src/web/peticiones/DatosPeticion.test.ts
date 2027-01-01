import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { type FichaPeticion, fichaPeticionSchema } from "../../shared/peticiones";
import { DatosPeticion } from "./DatosPeticion";

const PETICION: FichaPeticion = {
  id: 1,
  idExpediente: 412,
  codigoExpediente: "EXP-2026-0412",
  nemotecnico: "NEMO-PRUEBA-412",
  cadenaContratacion: [["SUM-A", "SUM-B"]],
  idSubsuministrador: 3,
  subsuministrador: "SUB-C",
  tipo: "PCSUB",
  resultado: "APROBADA",
  documento: { id: 1, nombre: "peticion-1-original.pdf" },
  idSolicitud: 1003,
};

const pintar = (cambios: Partial<FichaPeticion> = {}) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(DatosPeticion, { peticion: { ...PETICION, ...cambios } }),
    ),
  );
const campos = (html: string) =>
  [...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/gs)].map(([, nombre, valor = ""]) => [
    nombre,
    valor.replace(/<[^>]+>/g, ""),
  ]);

it("enseña los campos de la ficha del Access, con sus nombres y en su orden", () => {
  expect(campos(pintar(fichaPeticionSchema.parse(PETICION)))).toEqual([
    ["Expediente", "EXP-2026-0412"],
    ["Nemotécnico", "NEMO-PRUEBA-412"],
    ["ID Expediente", "412"],
    ["Cadena de contratación", "SUM-A → SUM-B"],
    ["Sub-suministrador", "SUB-C"],
    ["Tipo de petición", "PC-SUB"],
    ["Resultado de la evaluación interna", "Aprobada"],
    ["Documento original", "peticion-1-original.pdf"],
    ["ID Solicitud", "1003"],
  ]);
});

it("lo que falta dice «N/A»; sin solicitud, «Pendiente», y sin nombre, el número del sub-suministrador", () => {
  const vacia = pintar({
    codigoExpediente: null,
    nemotecnico: " ",
    cadenaContratacion: [],
    subsuministrador: null,
    documento: null,
    idSolicitud: null,
  });
  expect(campos(vacia).map(([, valor]) => valor)).toEqual([
    "N/A",
    "N/A",
    "412",
    "N/A",
    "Sub-suministrador 3",
    "PC-SUB",
    "Aprobada",
    "N/A",
    "Pendiente",
  ]);
  expect(vacia).not.toContain("<a ");
});

it("con varias cadenas, salen en una lista numerada", () => {
  const html = pintar({ cadenaContratacion: [["SUM-A", "SUM-B"], ["4"]] });
  expect(html).toContain("<ol><li>SUM-A → SUM-B</li><li>4</li></ol>");
});

it.each([
  ["CDCASUB", "CD/CA-SUB"],
  [" pcsub ", "PC-SUB"],
  ["OTRO", "OTRO"],
  ["", "N/A"],
])("el tipo guardado «%s» se lee «%s»", (tipo, texto) => {
  expect(campos(pintar({ tipo }))).toContainEqual(["Tipo de petición", texto]);
});

it("el único enlace es el de la solicitud vinculada: el documento todavía no se descarga", () => {
  const enlaces = [...pintar().matchAll(/<a [^>]*>/g)].map(([a]) => a);
  expect(enlaces).toHaveLength(1);
  expect(enlaces[0]).toContain('href="/solicitudes/1003"');
});

it.each([
  ["APROBADA", null, "Aprobada y todavía sin solicitud de Condor."],
  ["rechazada", null, "Rechazada por Telefónica. Avise al sub-suministrador fuera de Condor."],
  ["OTRO", null, undefined],
  ["APROBADA", 1003, undefined],
  ["RECHAZADA", 1003, undefined],
])("con resultado «%s» y solicitud %s, el aviso es «%s»", (resultado, idSolicitud, aviso) => {
  const html = pintar({ resultado, idSolicitud });
  expect(/<p[^>]*>(.*?)<\/p>/.exec(html)?.[1]).toBe(aviso);
});

it("lo guardado sale como texto, con sus saltos de línea", () => {
  const html = pintar({ nemotecnico: "<b>x</b>\ny" });
  expect(html).toContain("&lt;b&gt;x&lt;/b&gt;\ny");
  expect(html).toContain("sol-texto");
});
