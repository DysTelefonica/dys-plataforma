import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/auth";
import { Sidebar } from "./Sidebar";

const me: Me = {
  ahora: "2030-03-01T10:00:00.000Z",
  usuario: { id: "1", nombre: "Persona 1" },
  perfil: "Consulta",
  esAdmin: false,
  porLanzadera: true,
  suplantacion: null,
};
const pintar = (tablero: boolean | undefined) => {
  const client = new QueryClient();
  if (tablero !== undefined) client.setQueryData(["tablero", me.usuario.id], tablero);
  return renderToString(
    createElement(
      MemoryRouter,
      null,
      createElement(QueryClientProvider, { client }, createElement(Sidebar, { me })),
    ),
  );
};

describe("«Mejoras y propuestas» en el menú", () => {
  it("lleva al tablero de Expedientes, fuera de la aplicación", () => {
    expect(pintar(true)).toMatch(
      /<a class="sl" href="\/desarrollo\/tareas\/expedientes">(?:(?!<\/a>).)*Mejoras y propuestas/,
    );
  });

  it.each([
    ["sin nada que hacer en él", false],
    ["mientras no se sabe", undefined],
  ])("%s no sale, y el resto del menú sí", (_caso, tablero) => {
    const html = pintar(tablero);
    expect(html).not.toContain("Mejoras y propuestas");
    expect(html).toContain("Catálogo de funciones");
  });
});
