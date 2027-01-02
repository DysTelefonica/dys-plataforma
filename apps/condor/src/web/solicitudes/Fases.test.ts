import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { EstadoHistorial } from "../../shared/historial";
import { DetalleFase, Fases, fasesVisibles, idFaseActual } from "./Fases";

const texto = (html: string) => html.replace(/<[^>]+>/g, "");
const pintar = (parte: ReactElement) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, parte));

const DETALLE = {
  inicio: "2026-03-29T02:30:00",
  fin: "2026-12-16T12:00:00",
  cerradoPor: "Persona Prueba02",
  vueltas: 2,
  idAdjunto: 3,
};
const estado = (id: number, nombre: string, cambios: Partial<EstadoHistorial> = {}) => ({
  id,
  nombre,
  descripcion: `Descripción de ${nombre}`,
  minutos: 1501,
  detalle: null,
  ...cambios,
});
const NOMBRES = [
  "PREREGISTRO",
  "REGISTRO",
  "DESARROLLO",
  "MODIFICACIÓN",
  "VALIDACIÓN",
  "REVISIÓN",
  "FORMALIZACIÓN",
  "APROBADA",
  "Rechazado",
];
/** The server gives `detalle` to the phases before the current one. */
const estados = (actual: number) =>
  NOMBRES.map((nombre, i) =>
    estado(i + 1, nombre, i + 1 < actual && !(actual === 9 && i === 7) ? { detalle: DETALLE } : {}),
  );
const situaciones = (actual: number) =>
  fasesVisibles(estados(actual), actual).map((f) => [f.estado.id, f.situacion]);
const linea = (actual: number) =>
  pintar(
    createElement(Fases, {
      estados: estados(actual),
      idActual: actual,
      actual: createElement("p", null, "Contenido de la fase actual"),
      detalle: () => "Detalle",
    }),
  );
const pasos = (html: string) => [...html.matchAll(/<li[^>]*>.*?<\/li>/gs)].map(([li]) => li);

it("sigue el orden del catálogo: terminadas, actual y no alcanzadas, sin «Rechazado»", () => {
  expect(situaciones(3)).toEqual([
    [1, "terminada"],
    [2, "terminada"],
    [3, "actual"],
    [4, "pendiente"],
    [5, "pendiente"],
    [6, "pendiente"],
    [7, "pendiente"],
    [8, "pendiente"],
  ]);
});

it("en una rechazada sale «Rechazado» como actual y no la aprobación", () => {
  expect(situaciones(9).map(([id]) => id)).toEqual([1, 2, 3, 4, 5, 6, 7, 9]);
  expect(situaciones(9).at(-1)).toEqual([9, "actual"]);
});

it("el estado actual sale del nombre del resumen, y el rechazo manda", () => {
  const lista = estados(3);
  expect(idFaseActual({ estado: "DESARROLLO", rechazada: false }, lista)).toBe(3);
  expect(idFaseActual({ estado: null, rechazada: false }, lista)).toBeUndefined();
  expect(idFaseActual({ estado: "otro", rechazada: true }, lista)).toBe(9);
});

it("es una lista ordenada que dice con palabras cómo está cada fase", () => {
  const html = linea(3);
  expect(html).toMatch(/^<ol[^>]*aria-label="Fases de la solicitud"/);
  expect(html.match(/aria-current="step"/g)).toHaveLength(1);
  const [primera = "", , actual = "", futura = ""] = pasos(html);
  expect(texto(primera)).toBe("PREREGISTRO. Fase terminadaDescripción de PREREGISTRO");
  expect(actual).toContain('aria-current="step"');
  expect(texto(actual)).toBe("DESARROLLO. Fase actualContenido de la fase actual");
  expect(texto(futura)).toBe("MODIFICACIÓN. Fase no alcanzadaDescripción de MODIFICACIÓN");
});

it("solo las terminadas llevan lupa, cerrada y con nombre", () => {
  const html = linea(3);
  const lupas = [...html.matchAll(/<button[^>]*aria-label="([^"]+)"[^>]*>/g)];
  expect(lupas.map(([, nombre]) => nombre)).toEqual([
    "Ver detalle de PREREGISTRO",
    "Ver detalle de REGISTRO",
  ]);
  expect(lupas.every(([boton]) => boton.includes('aria-expanded="false"'))).toBe(true);
  expect(texto(html)).not.toContain("DetalleDetalle");
});

it("el detalle de una fase lleva inicio, fin, total, quién la cerró, ciclos y documento", () => {
  const html = pintar(
    createElement(DetalleFase, {
      idSolicitud: "1005",
      estado: estado(3, "DESARROLLO", { detalle: DETALLE }),
    }),
  );
  const campos = [...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/gs)].map(([, n, v = ""]) => [
    n,
    texto(v),
  ]);
  expect(campos).toEqual([
    ["Inicio:", "29/03/2026 02:30"],
    ["Fin:", "16/12/2026 12:00"],
    ["Total:", "1d 1h 1m"],
    ["Actor cierre:", "Persona Prueba02"],
    ["Ciclos:", "2 iteraciones"],
  ]);
  expect(texto(html)).toContain("Abrir Word de DESARROLLO");
});

it("sin registro pone «-», en el RAC cuenta vueltas y sin documento no lo ofrece", () => {
  const vacio = { inicio: null, fin: null, cerradoPor: null, idAdjunto: null };
  const pintado = (id: number, vueltas: number | null) =>
    texto(
      pintar(
        createElement(DetalleFase, {
          idSolicitud: "1005",
          estado: estado(id, "X", { minutos: 0, detalle: { ...vacio, vueltas } }),
        }),
      ),
    );
  expect(pintado(6, 2)).toBe("Inicio:-Fin:-Total:0mActor cierre:Ciclos:v2");
  expect(pintado(4, 1)).toContain("Ciclos:1 iteraciones");
  expect(pintado(2, null)).not.toContain("Ciclos");
});
