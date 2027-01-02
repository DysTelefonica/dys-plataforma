import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { EnvioRac, EstadoHistorial, RechazoCalidad } from "../../shared/historial";
import { EnviosRac, Estados, Rechazos, recuentoRechazos } from "./Historial";

const texto = (html: string) => html.replace(/<[^>]+>/g, "");
/** Text of each cell, by row. The second row of a rejection is its changes. */
const filas = (html: string) =>
  [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)]
    .slice(1)
    .map(([, fila = ""]) =>
      [...fila.matchAll(/<(?:th|td)[^>]*>(.*?)<\/(?:th|td)>/gs)].map(([, c = ""]) => texto(c)),
    );

/** Values of the lines of each entry of a list, and after them what hangs under it. */
const entradas = (html: string) =>
  html
    .split("<li>")
    .slice(1)
    .flatMap((entrada) => {
      const [lineas = "", debajo = ""] = entrada.split("</dl>");
      const valores = [...lineas.matchAll(/<dd>(.*?)<\/dd>/gs)].map(([, v = ""]) => texto(v));
      const titulo = /<p class="sol-ventana-titulo">(.*?)<\/p>/s.exec(lineas)?.[1];
      const primera = titulo ? [texto(titulo), ...valores] : valores;
      const resto = texto(debajo);
      return resto ? [primera, [resto]] : [primera];
    });

const conCliente = (parte: ReactElement) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, parte));

const estado = (id: number, nombre: string, cambios: Partial<EstadoHistorial> = {}) => ({
  id,
  nombre,
  descripcion: "Del catálogo",
  minutos: 0,
  detalle: null,
  ...cambios,
});
const DETALLE = {
  inicio: "2026-03-29T02:30:00",
  fin: "2026-12-16T12:00:00",
  cerradoPor: "Persona Prueba02",
  vueltas: 2,
  idAdjunto: 3,
};
const ESTADOS: EstadoHistorial[] = [
  estado(1, "PREREGISTRO", { detalle: DETALLE }),
  estado(3, "DESARROLLO", { minutos: 1501, detalle: DETALLE }),
  estado(4, "MODIFICACIÓN"),
  estado(5, "VALIDACIÓN"),
  estado(6, "REVISIÓN", { minutos: 60 }),
];
/** What each phase is and did is said by the timeline: here only the times, as «Ver Tiempos». */
it("cada estado dice cuánto duró, y 0m si no se ha pasado por él", () => {
  const html = renderToStaticMarkup(createElement(Estados, { estados: ESTADOS }));
  expect(filas(html)).toEqual([
    ["PREREGISTRO", "0m"],
    ["DESARROLLO", "1d 1h 1m"],
    ["MODIFICACIÓN", "0m"],
    ["VALIDACIÓN", "0m"],
    ["REVISIÓN", "1h 0m"],
  ]);
});

const CAMPO = {
  campo: "Plano / Especificación",
  antes: null,
  despues: "<b>Línea 1</b>\nLínea 2",
  modificadoPor: "Persona Prueba03",
  fecha: "2026-12-20T10:05:00",
};
const CAMBIOS = {
  modificadoPor: null,
  fecha: null,
  bloques: [
    { nombre: "DETALLE Y DESCRIPCIÓN", campos: [CAMPO] },
    { nombre: "MOTIVOS", campos: [] },
  ],
  ilegible: false,
};
const SIN_CAMPOS = { ...CAMBIOS, bloques: [] };
const rechazo = (cambios: RechazoCalidad["cambios"]): RechazoCalidad => ({
  fecha: "2026-12-18T09:00:00",
  autor: "Persona Prueba02",
  motivo: "Falta el plano",
  comentarios: "Uno\nDos",
  cambios,
});
const rechazos = (...lista: RechazoCalidad[]) =>
  renderToStaticMarkup(createElement(Rechazos, { rechazos: lista }));

it("cada rechazo lleva su fecha, persona, motivo y comentarios, y dice si tiene cambios", () => {
  const datos = ["18/12/2026", "Persona Prueba02", "Falta el plano", "Uno\nDos"];
  const vacio = { fecha: null, autor: "", motivo: null, comentarios: " ", cambios: null };
  const lista = [
    rechazo(null),
    rechazo({ ...SIN_CAMPOS, ilegible: true }),
    rechazo(SIN_CAMPOS),
    vacio,
  ];
  expect(entradas(rechazos(...lista))).toEqual([
    datos,
    ["No se guardó ningún cambio tras este rechazo."],
    datos,
    ["Hay cambios guardados tras este rechazo, pero no se pueden leer."],
    datos,
    ["Los datos que se cambiaron tras este rechazo volvieron a su valor anterior."],
    ["-", "", "", ""],
    ["No se guardó ningún cambio tras este rechazo."],
  ]);
  expect(texto(rechazos())).toBe("No hay rechazos de Calidad.");
});

it("el recuento de rechazos dice cuántos tienen cambios, también los ilegibles", () => {
  expect(recuentoRechazos([])).toBe("(0)");
  expect(recuentoRechazos([rechazo(null), rechazo(SIN_CAMPOS)])).toBe("(2)");
  expect(
    recuentoRechazos([rechazo(null), rechazo(CAMBIOS), rechazo({ ...SIN_CAMPOS, ilegible: true })]),
  ).toBe("(3, 2 con cambios)");
});

it("los cambios llevan campo, antes, después, persona y fecha, como texto", () => {
  const html = rechazos(rechazo(CAMBIOS));
  const cambios = html.slice(html.indexOf("<details>"));
  expect(texto(cambios)).toMatch(/^Ver cambios tras el rechazo del 18\/12\/2026 09:00/);
  expect(cambios).toContain("<caption>DETALLE Y DESCRIPCIÓN</caption>");
  expect(filas(cambios)).toEqual([
    [
      "Plano / Especificación",
      "(Vacío)",
      "&lt;b&gt;Línea 1&lt;/b&gt;\nLínea 2",
      "Persona Prueba03 el 20/12/2026 10:05",
    ],
  ]);
  expect(texto(cambios)).toMatch(/MOTIVOS: sin cambios\.$/);
});

it("cada envío al RAC lleva su vuelta, resultado, fechas, persona y comentarios", () => {
  const envio: EnvioRac = {
    vuelta: 2,
    envio: "2026-11-04T09:00:00",
    recepcion: "2026-11-20T09:30:00",
    usuario: "Persona Prueba02",
    resultado: "COMENTARIOS",
    observaciones: "Falta el ensayo",
    idAdjunto: 5,
  };
  const pendiente: EnvioRac = {
    ...envio,
    vuelta: null,
    recepcion: null,
    usuario: null,
    resultado: "PENDIENTE",
    observaciones: null,
  };
  const pintar = (envios: EnvioRac[]) =>
    conCliente(createElement(EnviosRac, { idSolicitud: "1005", envios }));
  const fechas = ["04/11/2026", "20/11/2026"];
  // Each round has its number as heading, as there is more than one.
  expect(
    entradas(
      pintar([envio, { ...envio, vuelta: 1, resultado: "APROBADO", idAdjunto: null }, pendiente]),
    ),
  ).toEqual([
    [
      "Vuelta 2",
      ...fechas,
      "Persona Prueba02",
      "COMENTARIOS [Word] de la vuelta 2",
      "Falta el ensayo",
    ],
    ["Vuelta 1", ...fechas, "Persona Prueba02", "APROBADO ", "Falta el ensayo"],
    ["Sin número", "04/11/2026", "-", "", "PENDIENTE [Word]", "(Vacio)"],
  ]);
  expect(entradas(pintar([envio]))[0]?.[0]).toBe("04/11/2026");
  expect(texto(pintar([]))).toBe("No hay envíos al RAC.");
});
