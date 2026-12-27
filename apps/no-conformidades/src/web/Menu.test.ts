import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/me";
import { Menu } from "./Menu";

const persona = (rol: Me["rol"], tablero: boolean): Me => ({
  nombre: "Persona Prueba01",
  rol,
  tablero,
});

const textos = (html: string) => html.split(/<[^>]*>/).filter(Boolean);

/** Cada grupo con sus entradas: lo que se lee y, si es un enlace, su dirección. */
function menu(me: Me): Record<string, string[]> {
  const html = renderToString(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(MemoryRouter, null, createElement(Menu, { me })),
    ),
  );
  const grupos = [...html.matchAll(/<p[^>]* id="([^"]+)"[^>]*>([^<]+)<\/p>/g)];
  return Object.fromEntries(
    [...html.matchAll(/<ul aria-(labelledby|label)="([^"]+)">(.*?)<\/ul>/g)].map(
      ([, tipo, valor, lista = ""]) => [
        tipo === "label" ? valor : grupos.find(([, id]) => id === valor)?.[2],
        [...lista.matchAll(/<li>(.*?)<\/li>/g)].map(([, entrada = ""]) => {
          const enlace = /^<a [^>]*href="([^"]+)"/.exec(entrada);
          // Lo que no lleva a ningún sitio lo dice también a los lectores de pantalla.
          if (!enlace) expect(entrada).toMatch(/^<button [^>]*aria-disabled="true"/);
          else expect(entrada).not.toContain("target=");
          return [...textos(entrada), ...(enlace ? [enlace[1]] : [])].join(" · ");
        }),
      ],
    ),
  );
}

const CATALOGO = "Catálogo de funciones · /desarrollo/catalogo/nc";
const RESTRINGIDA = "Solo Calidad y administradores";

describe("menú", () => {
  it.each(["administrador", "calidad"] as const)("%s ve todas las entradas", (rol) => {
    expect(menu(persona(rol, true))).toEqual({
      Inicio: ["Inicio · /"],
      Proyectos: [
        "Buscar no conformidad · /proyecto",
        "Nueva no conformidad · /nueva",
        "Seguimiento · /seguimiento",
        "Tipos · Próximamente",
        "Informe indicador · Próximamente",
      ],
      Auditorías: [
        "Buscar auditorías · /auditorias",
        "Buscar NC auditorías · /nc-auditoria",
        "Seguimiento · /seguimiento-auditorias",
        "Nueva auditoría · /nueva-auditoria",
        "Nueva NC de auditoría · /nueva-nc-auditoria",
      ],
      Ayuda: ["Ayuda · Próximamente"],
      "Catálogo y propuestas": [CATALOGO, "Mejoras y propuestas · /desarrollo/tareas/nc"],
    });
  });

  it("técnico: lo que no puede hacer dice por qué, y no hay auditorías ni tablero", () => {
    expect(menu(persona("tecnico", false))).toEqual({
      Inicio: ["Inicio · /"],
      Proyectos: [
        "Buscar no conformidad · /proyecto",
        `Nueva no conformidad · ${RESTRINGIDA}`,
        "Seguimiento · /seguimiento",
        `Tipos · ${RESTRINGIDA}`,
        `Informe indicador · ${RESTRINGIDA}`,
      ],
      Ayuda: ["Ayuda · Próximamente"],
      "Catálogo y propuestas": [CATALOGO],
    });
  });

  it("el enlace al tablero depende de lo que diga el servidor, no del rol", () => {
    expect(menu(persona("calidad", false))["Catálogo y propuestas"]).toEqual([CATALOGO]);
  });
});
