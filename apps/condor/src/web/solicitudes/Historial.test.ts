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

const conCliente = (parte: ReactElement) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, parte));

const estado = (id: number, nombre: string, cambios: Partial<EstadoHistorial> = {}) => ({
  id,
  nombre,
  descripcion: null,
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
const SIN_DETALLE = {
  inicio: null,
  fin: null,
  cerradoPor: null,
  vueltas: null,
  idAdjunto: null,
};
const ESTADOS: EstadoHistorial[] = [
  estado(1, "PRE-REGISTRO", { detalle: SIN_DETALLE }),
  estado(3, "DESARROLLO", { descripcion: "Del catálogo", minutos: 1501, detalle: DETALLE }),
  estado(4, "MODIFICACIÓN", { descripcion: "Del catálogo" }),
  estado(5, "VALIDACIÓN", { descripcion: "Sin visitar" }),
  estado(6, "REVISIÓN", { minutos: 60 }),
  estado(8, "APROBADA"),
  estado(9, "Rechazado"),
];
const estados = (actual: string | null | undefined, descripcionActual: string | null = null) =>
  conCliente(
    createElement(Estados, { idSolicitud: "1005", estados: ESTADOS, actual, descripcionActual }),
  );

it("cada estado dice con palabras si es pasado, actual o futuro, y cuánto duró", () => {
  const html = estados("MODIFICACIÓN", "La del resumen");
  expect(filas(html)).toEqual([
    ["PRE-REGISTRO Pasado", "0m", "N/A", "N/A", "N/A", ""],
    [
      "DESARROLLO PasadoDel catálogo",
      "1d 1h 1m",
      "29/03/2026 02:30",
      "16/12/2026 12:00",
      "Persona Prueba02",
      "2",
    ],
    ["Descargar el documento de DESARROLLO"],
    ["MODIFICACIÓN ActualLa del resumen", "0m", "", "", "", ""],
    ["VALIDACIÓN FuturoSin visitar", "", "", "", "", ""],
    ["REVISIÓN Futuro", "1h 0m", "", "", "", ""],
    ["APROBADA Futuro", "", "", "", "", ""],
    ["Rechazado No aplica", "", "", "", "", ""],
  ]);
  expect(html.match(/aria-current="step"/g)).toHaveLength(1);
});

it("si está rechazada, la aprobación no aplica", () => {
  expect(
    filas(estados("Rechazado"))
      .slice(-2)
      .map(([nombre]) => nombre),
  ).toEqual(["APROBADA No aplica", "Rechazado Actual"]);
});

it("sin saber el estado actual no llama futuro a ninguno", () => {
  for (const actual of [undefined, null]) {
    const html = estados(actual);
    expect(html).not.toContain("Futuro");
    expect(html).not.toContain("aria-current");
    expect(filas(html)[4]?.[0]).toBe("VALIDACIÓNSin visitar");
  }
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
  const datos = ["18/12/2026 09:00", "Persona Prueba02", "Falta el plano", "Uno\nDos"];
  const vacio = { fecha: null, autor: "", motivo: null, comentarios: " ", cambios: null };
  const lista = [
    rechazo(null),
    rechazo({ ...SIN_CAMPOS, ilegible: true }),
    rechazo(SIN_CAMPOS),
    vacio,
  ];
  expect(filas(rechazos(...lista))).toEqual([
    datos,
    ["No se guardó ningún cambio tras este rechazo."],
    datos,
    ["Hay cambios guardados tras este rechazo, pero no se pueden leer."],
    datos,
    ["Los datos que se cambiaron tras este rechazo volvieron a su valor anterior."],
    ["Sin fecha", "N/A", "N/A", "N/A"],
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
  const fechas = ["04/11/2026 09:00", "20/11/2026 09:30"];
  expect(
    filas(
      pintar([envio, { ...envio, vuelta: 1, resultado: "APROBADO", idAdjunto: null }, pendiente]),
    ),
  ).toEqual([
    ["Vuelta 2", "Con comentarios", ...fechas, "Persona Prueba02", "Falta el ensayo"],
    ["Descargar el documento de la vuelta 2"],
    ["Vuelta 1", "Aprobado", ...fechas, "Persona Prueba02", "Falta el ensayo"],
    ["Sin número", "Pendiente", "04/11/2026 09:00", "N/A", "N/A", "N/A"],
    ["Descargar el documento"],
  ]);
  expect(texto(pintar([]))).toBe("No hay envíos al RAC.");
});
