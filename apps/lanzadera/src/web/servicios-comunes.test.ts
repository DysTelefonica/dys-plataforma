import type { ServiciosComunes } from "@dys/ui/servicios-comunes";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/auth";
import { Cabecera } from "./Cabecera";
import { Lateral } from "./Lateral";

describe("el menú", () => {
  const me: Me = {
    ahora: "2030-03-01T10:00:00.000Z",
    usuario: { id: 1, email: "p1@ejemplo.invalid", nombre: "Persona 1", cargo: "" },
    esAdmin: false,
    tokens: false,
    entornoPruebas: true,
    aplicaciones: [],
    otrasAplicaciones: [],
    suplantacion: null,
  };
  const pintar = (servicios: ServiciosComunes) =>
    renderToString(
      createElement(
        MemoryRouter,
        null,
        createElement(Lateral, { me, resumen: undefined, servicios }),
      ),
    );
  const enlace = (href: string, nombre: string) =>
    new RegExp(`<a href="${href}">(?:(?!</a>).)*${nombre}`);
  const TABLERO = enlace("/desarrollo/", "Mejoras y propuestas");
  const CATALOGO = enlace("/desarrollo/catalogo", "Catálogo de funciones");

  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])("tablero %s y catálogo %s: solo las entradas que tocan", (tablero, catalogo) => {
    const html = pintar({ tablero, catalogo });
    expect(TABLERO.test(html)).toBe(tablero);
    expect(CATALOGO.test(html)).toBe(catalogo);
    if (!tablero) expect(html).not.toContain("Mejoras y propuestas");
    // El resto del menú está siempre.
    expect(html).toContain("Inicio");
    expect(html).toContain("Catálogo de aplicaciones");
  });

  it.each<[string, Me["suplantacion"]]>([
    ["en su nombre", null],
    [
      "vista por otra persona",
      {
        actor: { id: 9, nombre: "Persona 9" },
        sujeto: { id: 1, nombre: "Persona 1" },
        motivo: "Comprobar",
        finPrevisto: "2030-03-01T10:15:00.000Z",
        modo: "ver",
      },
    ],
  ])("la bombilla de la cabecera sigue la misma regla, %s", (_caso, suplantacion) => {
    const cabecera = (servicios: ServiciosComunes) =>
      renderToString(
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(
            MemoryRouter,
            null,
            createElement(Cabecera, { me: { ...me, suplantacion }, servicios }),
          ),
        ),
      );
    expect(cabecera({ tablero: true, catalogo: false })).toMatch(
      /<a class="iconbtn" href="\/desarrollo\/"[^>]*>(?:(?!<\/a>).)*Mejoras y propuestas/,
    );
    const sin = cabecera({ tablero: false, catalogo: true });
    expect(sin).not.toContain("/desarrollo/");
    expect(sin).not.toMatch(/mejora/i);
  });
});
