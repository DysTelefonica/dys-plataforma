import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/auth";
import { Cabecera } from "./Cabecera";
import { Lateral } from "./Lateral";

const permisos = {} as Me["aplicaciones"][number]["permisos"];
const app = (clave: string, nombre: string, url: string | null) => ({
  clave,
  nombre,
  descripcion: "",
  permisos,
  url,
});
const me: Me = {
  ahora: "2030-03-01T10:00:00.000Z",
  usuario: { id: 1, email: "p1@ejemplo.invalid", nombre: "Persona 1", cargo: "Cargo" },
  esAdmin: false,
  tokens: false,
  entornoPruebas: false,
  // En Access primero a propósito: el panel enseña antes las que tienen web.
  aplicaciones: [
    app("riesgos", "Riesgos", null),
    app("expedientes", "Expedientes", "/expedientes/"),
    app("nc", "No Conformidades", "/no-conformidades/"),
  ],
  otrasAplicaciones: [],
  suplantacion: null,
};
const servicios = { tablero: false, catalogo: false };
const cabecera = (datos: Me) =>
  renderToString(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      // La cabecera lleva un enlace de la aplicación («Mi perfil»): como en la página, va dentro de un enrutador.
      createElement(MemoryRouter, null, createElement(Cabecera, { me: datos, servicios })),
    ),
  ).replace(/<!-- -->/g, "");

describe("el botón de aplicaciones de la cabecera", () => {
  it("ocupa el sitio de la marca y dice dónde se está", () => {
    const html = cabecera(me);
    expect(html).toMatch(
      /<header class="top"><span class="top-marca"><svg class="logo-telefonica"[^>]*>.*?<\/svg><\/span><span class="top-sep" aria-hidden="true"><\/span><div class="cambio-app"><button class="cambio"/,
    );
    expect(html).toContain("Cambiar de aplicación. Está en </span>Lanzadera");
    expect(html).not.toContain('aria-label="Lanzadera, inicio"');
    expect(html).toContain('id="busqueda"');
  });

  it("sale aunque no tenga ninguna aplicación", () => {
    expect(cabecera({ ...me, aplicaciones: [] })).toContain('class="cambio"');
  });

  it("no pide nada a la Lanzadera: no hay consulta del marco", () => {
    const client = new QueryClient();
    renderToString(
      createElement(
        QueryClientProvider,
        { client },
        createElement(MemoryRouter, null, createElement(Cabecera, { me, servicios })),
      ),
    );
    expect(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey[0]),
    ).not.toContain("marco");
  });
});

describe("el menú lateral no cambia", () => {
  it("sigue con sus secciones, sus aplicaciones y «En Access»", () => {
    const html = renderToString(
      createElement(
        MemoryRouter,
        null,
        createElement(Lateral, { me, resumen: undefined, servicios }),
      ),
    );
    expect(html).toContain("Tus aplicaciones");
    expect(html).toContain('<a href="/expedientes/">');
    expect(html).toContain("En Access");
    expect(html).not.toContain("apps-item");
  });
});
