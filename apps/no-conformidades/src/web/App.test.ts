import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../shared/me";
import { App } from "./App";
import { ErrorApi, fetchMe, urlApi } from "./api";

const ME: Me = { nombre: "Persona Prueba01" };

/** La página con lo último que se supo de la persona y, si lo hubo, el fallo al preguntarlo. */
function pintar(me: Me | undefined, error?: Error): string {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false, retryOnMount: false } },
  });
  if (me) cliente.setQueryData(["me"], me);
  if (error) {
    cliente
      .getQueryCache()
      .build(cliente, { queryKey: ["me"] })
      .setState({ status: "error", error });
  }
  // React separa los textos contiguos con comentarios.
  return renderToString(
    createElement(QueryClientProvider, { client: cliente }, createElement(App)),
  ).replaceAll("<!-- -->", "");
}

const LANZADERA = 'href="/">Volver a la Lanzadera</a>';

describe("página de inicio", () => {
  it("mientras no se sabe quién entra, lo dice", () => {
    expect(pintar(undefined)).toContain("Cargando…");
  });

  it("dice quién ha entrado", () => {
    const html = pintar(ME);
    expect(html).toContain("No Conformidades</h1>");
    expect(html).toContain("Ha entrado <b>Persona Prueba01</b>");
    expect(html).toContain(LANZADERA);
    expect(html).not.toContain('role="alert"');
  });

  it("sin sesión, lo dice y lleva a la Lanzadera", () => {
    const html = pintar(undefined, new ErrorApi(401));
    expect(html).toContain("No ha iniciado sesión.");
    expect(html).toContain(LANZADERA);
    expect(html).not.toContain("caducado");
  });

  it("si la sesión caduca con la página abierta, avisa y ofrece volver a entrar", () => {
    const html = pintar(ME, new ErrorApi(401));
    expect(html).toContain("Su sesión ha caducado.");
    expect(html).toContain(`href="${import.meta.env.BASE_URL}">Volver a entrar</a>`);
    expect(html).toContain("Persona Prueba01");
  });

  it.each([
    ["al entrar", undefined],
    ["con la página abierta", ME],
  ])("sin permiso %s, lo dice y no enseña la aplicación", (_caso, me) => {
    const html = pintar(me, new ErrorApi(403));
    expect(html).toContain("No tiene acceso a No Conformidades.");
    expect(html).toContain(LANZADERA);
    expect(html).not.toContain("Persona Prueba01");
  });

  it.each([
    ["el servidor falla", new ErrorApi(503)],
    ["no hay conexión", new TypeError("Failed to fetch")],
  ])("si %s, no lo confunde con la sesión y deja reintentar", (_caso, error) => {
    const html = pintar(undefined, error);
    expect(html).toContain("No se ha podido conectar con el servidor.");
    expect(html).toContain("Reintentar</button>");
    expect(html).not.toMatch(/sesión|acceso/);
  });
});

describe("API", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("cuelga de la base de la web", () => {
    expect(urlApi("/api/me", "/nc/")).toBe("/nc/api/me");
    expect(urlApi("/api/me", "/")).toBe("/api/me");
  });

  it("devuelve la persona, y un rechazo es un ErrorApi con su estado", async () => {
    vi.stubGlobal("fetch", async () => Response.json(ME));
    expect(await fetchMe()).toEqual(ME);
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 403 }));
    await expect(fetchMe()).rejects.toMatchObject({ estado: 403 });
  });
});
