import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { type AdjuntoSolicitud, adjuntosSolicitudSchema } from "../../shared/adjuntos";
import { Adjuntos } from "./Adjuntos";

const ADJUNTO: AdjuntoSolicitud = {
  id: 7,
  nombre: "informe.pdf",
  tipo: "Adjuntado",
  etapa: "REGISTRO",
  etapaNombre: null,
  descripcion: "Uno\nDos",
};
const pintar = (...adjuntos: AdjuntoSolicitud[]) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(Adjuntos, { ...adjuntosSolicitudSchema.parse({ adjuntos }), id: "1001" }),
    ),
  );
const celdas = (html: string) =>
  [...html.matchAll(/<(?:th|td)[^>]*>(.*?)<\/(?:th|td)>/gs)].map(([, c = ""]) =>
    c.replace(/<[^>]+>/g, ""),
  );

it("[CON-009/abrir-adjuntos] enseña las columnas del Access y lo guardado como texto", () => {
  const html = pintar(ADJUNTO, { ...ADJUNTO, id: 8, nombre: "<b>x</b>.pdf", tipo: "Generado" });
  expect(celdas(html)).toEqual([
    "Nombre",
    "Tipo",
    "Etapa",
    "Descripción",
    "Descargar informe.pdf",
    "Adjuntado",
    "REGISTRO",
    "Uno\nDos",
    "Descargar &lt;b&gt;x&lt;/b&gt;.pdf",
    "Generado",
    "REGISTRO",
    "Uno\nDos",
  ]);
  expect(html.match(/<button/g)).toHaveLength(2);
});

it.each([
  ["3", "DESARROLLO TÉCNICO", "DESARROLLO TÉCNICO"],
  ["99", null, "Estado ID 99"],
  ["Cierre", null, "Cierre"],
  [" ", null, "N/A"],
  [null, null, "N/A"],
])("la etapa guardada «%s» (estado: %s) se lee «%s»", (etapa, etapaNombre, texto) => {
  expect(celdas(pintar({ ...ADJUNTO, etapa, etapaNombre }))[6]).toBe(texto);
});

it.each(["", " "])("lo que falta dice «N/A»; con el nombre «%s» no se descarga", (nombre) => {
  const html = pintar({ ...ADJUNTO, nombre, tipo: null, descripcion: null });
  expect(celdas(html).slice(4)).toEqual(["Sin nombre", "N/A", "REGISTRO", "N/A"]);
  expect(html).not.toContain("<button");
});

it("sin adjuntos lo dice", () => {
  expect(pintar()).toBe('<p class="sub">No hay adjuntos.</p>');
});
