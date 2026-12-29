import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/me";
import { App } from "./App";
import type { RutaCatalogo } from "./catalogo-ruta";

/** Entra en una aplicación, pero no tiene papel en el tablero. */
const SIN_PAPEL: Me = {
  id: "101",
  name: "Persona Prueba01",
  adminGeneral: false,
  permisosPorAplicacion: { nc: { EsUsuarioTecnico: true } },
  datosReales: false,
  aplicaciones: [],
};

function pintar(me: Me, catalogo: RutaCatalogo | null): string {
  const cliente = new QueryClient();
  cliente.setQueryData(["me"], me);
  cliente.setQueryData(
    ["catalogos"],
    [
      { clave: "nc", nombre: "Una", totalFunciones: 3, respondidas: 1, terminado: false },
      { clave: "otra", nombre: "Otra", totalFunciones: 2, respondidas: 2, terminado: true },
    ],
  );
  return renderToString(
    createElement(QueryClientProvider, { client: cliente }, createElement(App, { catalogo })),
  ).replaceAll("<!-- -->", "");
}

describe("el catálogo de funciones", () => {
  it("lo ve quien no tiene papel en el tablero, que sigue cerrado para esa persona", () => {
    const html = pintar(SIN_PAPEL, { clave: null, resultados: false });
    expect(html).toContain("Ha respondido 1 de 3 funciones.");
    expect(html).not.toContain("Sin acceso");
    expect(pintar(SIN_PAPEL, null)).toContain("Sin acceso a las tareas de desarrollo");
  });

  it.each([
    ["ver", "No se puede responder el catálogo."],
    ["actuar", "queda registrada con el nombre de ambas personas"],
  ] as const)("en modo «%s» la franja habla del catálogo, no de tareas", (mode, texto) => {
    const me: Me = { ...SIN_PAPEL, impersonation: { actor: "Persona Prueba09", mode } };
    const html = pintar(me, { clave: null, resultados: false });
    expect(html).toContain(texto);
    expect(html).not.toContain("ficha");
  });
});
