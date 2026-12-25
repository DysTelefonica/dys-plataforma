import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/me";
import type { DetalleTarea } from "../shared/tablero";
import { App } from "./App";
import { Proveedor } from "./contexto";
import { ErrorApi, mensajeError } from "./errores";
import { Panel } from "./panel";

/*
 * Al volver a la pestaña se recargan los datos ya cargados. Si la sesión ha caducado, esa recarga falla con 401: se
 * avisa, pero lo que hay en pantalla (y lo escrito en sus formularios) se queda.
 */
const CADUCADA = new ErrorApi(401, mensajeError(401, undefined, false));
const AVISO = "Su sesión ha caducado.";

const me = {
  name: "Persona Prueba01",
  adminGeneral: false,
  aplicaciones: [
    { clave: "alfa", nombre: "Aplicación Alfa", repositorio: "org-ejemplo/repo-alfa" },
  ],
  datosReales: false,
} as unknown as Me;

const tarea = {
  id: 7,
  codigo: "DES-0007",
  aplicacion: "alfa",
  aplicacionActiva: true,
  titulo: "Tarea de ejemplo",
  descripcion: "Descripción de ejemplo",
  columna: "prueba",
  ronda: 1,
  autor: "Persona Prueba01",
  creadaEn: "2026-12-01T10:00:00.000Z",
  fechaPrevista: "2026-12-20",
  solicitantes: ["Persona Prueba01"],
  resolutores: [],
  ultimoMotivoRechazo: null,
  numPantallazos: 0,
  numPrs: 0,
  pantallazos: [],
  movimientos: [],
  rondas: [{ numero: 1, version: "abc1234", ficha: null, issues: [], prs: [] }],
} as unknown as DetalleTarea;

function pintar(contenido: ReactNode, datos: readonly [readonly unknown[], unknown][]): string {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false, retryOnMount: false } },
  });
  for (const [clave, valor] of datos) {
    cliente.setQueryData(clave, valor);
    cliente
      .getQueryCache()
      .find({ queryKey: clave })
      ?.setState({ status: "error", error: CADUCADA });
  }
  return renderToString(createElement(QueryClientProvider, { client: cliente }, contenido));
}

describe("la sesión caduca con la pantalla abierta", () => {
  it("el tablero sigue en pantalla y se avisa", () => {
    const html = pintar(createElement(App), [
      [["me"], me],
      [["tareas"], [tarea]],
    ]);
    expect(html).toContain("Tarea de ejemplo");
    expect(html).toContain(AVISO);
  });

  it("el detalle de la tarea abierta sigue en pantalla y se avisa", () => {
    const panel = createElement(Panel, {
      id: 7,
      modoInicial: "detalle",
      todas: [],
      onCerrar: () => {},
      onMover: () => {},
    });
    const html = pintar(
      createElement(Proveedor, { me } as Parameters<typeof Proveedor>[0], panel),
      [[["detalle", 7], tarea]],
    );
    expect(html).toContain("Descripción de ejemplo");
    expect(html).toContain(AVISO);
  });

  it("la ficha de prueba abierta sigue en pantalla y se avisa", () => {
    const panel = createElement(Panel, {
      id: 7,
      modoInicial: "ficha",
      todas: [],
      onCerrar: () => {},
      onMover: () => {},
    });
    const html = pintar(
      createElement(Proveedor, { me } as Parameters<typeof Proveedor>[0], panel),
      [[["detalle", 7], tarea]],
    );
    expect(html).toContain("<textarea");
    expect(html).toContain(AVISO);
  });
});
