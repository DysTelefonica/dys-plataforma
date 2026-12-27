import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/me";
import { App } from "./App";
import { ErrorApi, mensajeError } from "./errores";

// Con la sesión, «Volver a la Lanzadera» va en la cabecera; sin ella, en la propia página.
const VOLVER = '<a href="/">Volver a la Lanzadera</a>';
const VOLVER_SIN_SESION = '<a class="lk" href="/">Volver a la Lanzadera</a>';
const ME: Me = {
  name: "Persona Prueba01",
  adminGeneral: false,
  permisosPorAplicacion: {},
  datosReales: false,
  aplicaciones: [
    { clave: "alfa", nombre: "Aplicación Alfa", repositorio: "org-ejemplo/repo-alfa" },
  ],
};

function pintar(me: Me | ErrorApi, aplicacion: string | null = null): string {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false, retryOnMount: false } },
  });
  if (me instanceof ErrorApi) {
    cliente
      .getQueryCache()
      .build(cliente, { queryKey: ["me"] })
      .setState({ status: "error", error: me });
  } else {
    cliente.setQueryData(["me"], me);
    cliente.setQueryData(["tareas"], []);
  }
  // React separa los textos contiguos con comentarios.
  return renderToString(
    createElement(QueryClientProvider, { client: cliente }, createElement(App, { aplicacion })),
  ).replaceAll("<!-- -->", "");
}

describe("quién ha entrado y cómo se vuelve a la Lanzadera", () => {
  it("dice quién ha entrado y enlaza a la Lanzadera, sin franja de suplantación", () => {
    const html = pintar(ME);
    expect(html).toContain(VOLVER);
    expect(html).toContain("Ha entrado <b>Persona Prueba01</b>");
    expect(html).not.toContain("desde la Lanzadera");
  });

  it("si no se ha podido entrar, también se puede volver", () => {
    const html = pintar(new ErrorApi(401, mensajeError(401, undefined, false)));
    expect(html).toContain(VOLVER_SIN_SESION);
    expect(html).toContain("Su sesión ha caducado.");
  });

  it.each([
    ["ver", "Suplantación de solo lectura.", "Salir o actuar desde la Lanzadera"],
    ["actuar", "Modo «actuar».", "Salir desde la Lanzadera"],
  ] as const)(
    "en modo «%s» la franja dice quién suplanta y lleva a la Lanzadera",
    (mode, aviso, enlace) => {
      const me: Me = { ...ME, impersonation: { actor: "Persona Prueba09", mode } };
      // También si la persona suplantada no tiene acceso al tablero.
      for (const html of [pintar(me), pintar({ ...me, aplicaciones: [] })]) {
        expect(html).toContain(aviso);
        expect(html).toContain("Ha entrado <b>Persona Prueba09</b>");
        expect(html).toContain(`<a class="vexit" href="/">${enlace}</a>`);
      }
    },
  );
});

describe("el tablero de la aplicación que pide la dirección", () => {
  const dos: Me = {
    ...ME,
    aplicaciones: [
      ...ME.aplicaciones,
      { clave: "beta", nombre: "Aplicación Beta", repositorio: "org-ejemplo/repo-beta" },
    ],
  };
  const SIN_ACCESO = "Sin acceso a las tareas de esta aplicación";

  it("enseña esa aplicación a quien la tramita", () => {
    expect(pintar(dos, "beta")).toContain("<b>Aplicación Beta</b>");
    expect(pintar(dos)).not.toContain("<b>Aplicación Beta</b>");
  });

  it("dice que no hay acceso, sin enseñar otra, con una que no tramita o que no existe", () => {
    for (const html of [pintar(ME, "beta"), pintar(dos, "inventada")]) {
      expect(html).toContain(SIN_ACCESO);
      expect(html).not.toContain("Buscar tareas");
    }
    expect(pintar({ ...ME, aplicaciones: [] }, "beta")).toContain(
      "Sin acceso a las tareas de desarrollo",
    );
  });
});
