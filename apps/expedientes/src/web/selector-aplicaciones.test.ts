import type { Marco } from "@dys/ui/marco";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ComponentType, createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/auth";
import { Cabecera } from "./Cabecera";
import { Layout } from "./Layout";

const ME: Me = {
  ahora: "2030-03-01T10:00:00.000Z",
  usuario: { id: "2", nombre: "Persona Vista" },
  perfil: "Tramitación",
  esAdmin: false,
  porLanzadera: true,
  suplantacion: null,
};
const MARCO: Marco = {
  persona: { nombre: "Persona Vista", cargo: "Tramitación" },
  aplicaciones: [
    { clave: "expedientes", nombre: "Expedientes", url: "/expedientes/", estado: "web" },
    { clave: "nc", nombre: "No Conformidades", url: "/no-conformidades/", estado: "web" },
    { clave: "riesgos", nombre: "Riesgos", url: null, estado: "access" },
  ],
  suplantacion: null,
};
// `createElement` pasa los hijos aparte; el tipo de `Layout` los pide dentro de las propiedades.
const PaginaConMarco = Layout as ComponentType<{ me: Me; children?: ReactNode }>;
const sinComentarios = (html: string) => html.replace(/<!-- -->/g, "");
const envolver = (client: QueryClient, elemento: ReturnType<typeof createElement>) =>
  createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, elemento));

describe("la cabecera", () => {
  const cabecera = (me: Me, marco?: Marco | null) =>
    sinComentarios(
      renderToString(envolver(new QueryClient(), createElement(Cabecera, { me, marco }))),
    );

  it("con los datos del marco, el botón ocupa el sitio de la marca y ya no hay «Volver a la Lanzadera»", () => {
    const html = cabecera(ME, MARCO);
    expect(html).toMatch(
      /<header class="top"><span class="top-marca"><svg class="logo-telefonica"[^>]*>.*?<\/svg><\/span><span class="top-sep" aria-hidden="true"><\/span><div class="cambio-app"><button class="cambio"/,
    );
    expect(html).toContain("Cambiar de aplicación. Está en </span>Expedientes");
    expect(html).toContain('class="tema-wrap"');
    expect(html).not.toContain("Volver a la Lanzadera");
    expect(html).not.toContain('class="brand"');
    expect(html).not.toContain('aria-label="Lanzadera"');
  });

  it.each([
    ["mientras no llegan", undefined],
    ["si la Lanzadera no contesta", null],
  ])("%s se ve como siempre: la marca enlazada y «Volver a la Lanzadera»", (_caso, marco) => {
    const html = cabecera(ME, marco);
    expect(html).toContain('<a class="brand" aria-label="Expedientes, inicio" href="/"');
    expect(html).toContain('<a href="/">Volver a la Lanzadera</a>');
    expect(html).not.toContain("cambio");
  });

  it("sin la Lanzadera delante no hay botón, aunque hubiera datos", () => {
    const html = cabecera({ ...ME, porLanzadera: false, esAdmin: true }, MARCO);
    expect(html).not.toContain("cambio");
    expect(html).toContain('<a class="brand"');
    expect(html).toContain("Personas");
    expect(html).toContain("Cerrar sesión");
  });

  it("con el botón, la persona sigue sin «Cerrar sesión» ni «Personas»", () => {
    const html = cabecera({ ...ME, esAdmin: true }, MARCO);
    expect(html).not.toMatch(/Cerrar sesión|Personas/);
    expect(html).toContain("Persona Vista");
  });
});

describe("el marco de la página", () => {
  const layout = (me: Me, marco?: Marco | null) => {
    const client = new QueryClient();
    if (marco !== undefined) client.setQueryData(["marco", me.usuario.id], marco);
    const html = sinComentarios(
      renderToString(
        envolver(client, createElement(PaginaConMarco, { me }, createElement("p", null, "x"))),
      ),
    );
    return { html, client };
  };
  const consulta = (client: QueryClient, me: Me) =>
    client.getQueryCache().find({ queryKey: ["marco", me.usuario.id] })?.options as
      | Record<string, unknown>
      | undefined;

  it("detrás de la Lanzadera pide el marco de la persona vista, una sola vez", () => {
    const { client } = layout(ME);
    const opciones = consulta(client, ME);
    expect(opciones?.enabled).toBe(true);
    expect(opciones?.staleTime).toBe(Number.POSITIVE_INFINITY);
    expect(opciones?.gcTime).toBe(0);
    expect(opciones?.retry).toBe(false);
  });

  it("sin la Lanzadera no lo pide", () => {
    const me = { ...ME, porLanzadera: false };
    expect(consulta(layout(me).client, me)?.enabled).toBe(false);
  });

  it("con los datos pinta el botón y mantiene el menú lateral", () => {
    const { html } = layout(ME, MARCO);
    expect(html).toContain('class="cambio"');
    expect(html).toContain("Menú principal de Expedientes");
    expect(html).toContain("Búsqueda de expedientes");
  });

  it.each(["ver", "actuar"] as const)(
    "en «%s» el botón lleva las aplicaciones de la persona vista",
    (modo) => {
      const me: Me = {
        ...ME,
        suplantacion: {
          actor: { id: "1", nombre: "Admin Real" },
          sujeto: { id: "2", nombre: "Persona Vista" },
          modo,
        },
      };
      const { html } = layout(me, MARCO);
      expect(html).toContain('class="vbar');
      expect(html).toContain('class="cambio"');
      expect(html).not.toContain("Volver a la Lanzadera");
      expect(html).toContain("Salir");
    },
  );
});
