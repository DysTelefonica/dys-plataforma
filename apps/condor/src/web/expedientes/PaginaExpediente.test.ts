import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { PaginaExpediente } from "./PaginaExpediente";

const enlace = (state: unknown) => {
  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(
        MemoryRouter,
        { initialEntries: [{ pathname: "/expedientes/412", state }] },
        createElement(PaginaExpediente, { caducada: false }),
      ),
    ),
  );
  return /<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/.exec(html)?.slice(1);
};

it.each([
  ["/expedientes?pagina=2&q=x", "/expedientes?pagina=2&amp;q=x", "Volver a la búsqueda"],
  ["/expedientes", "/expedientes", "Volver a la búsqueda"],
  ["/peticiones/1?expediente=412", "/peticiones/1?expediente=412", "Volver a la petición"],
  [undefined, "/peticiones", "Ir a las peticiones"],
])("si viene de «%s», el enlace vuelve a «%s»", (desde, destino, texto) => {
  expect(enlace(desde && { desde })).toEqual([destino, texto]);
});
