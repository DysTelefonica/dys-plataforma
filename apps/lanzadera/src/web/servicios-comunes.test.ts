import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../shared/auth";
import { Cabecera } from "./Cabecera";
import { Lateral } from "./Lateral";
import { consultarServicios, type ServiciosComunes, SIN_SERVICIOS } from "./servicios-comunes";

const YO = "/desarrollo/api/me";
const CATALOGOS = "/desarrollo/api/catalogos";
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status });
const DATOS = { adminGeneral: true, aplicaciones: [{}] };
const yo = (adminGeneral: boolean, ...aplicaciones: string[]) =>
  json({ name: "Persona", adminGeneral, aplicaciones: aplicaciones.map((clave) => ({ clave })) });
const pagina = () =>
  new Response("<!doctype html><title>Lanzadera</title>", {
    headers: { "content-type": "text/html" },
  });

type Contesta = (url: string, init: RequestInit) => Response | Promise<Response>;
function servicio(contesta: Contesta) {
  const falso = vi.fn(async (url: string, init: RequestInit) => contesta(url, init));
  vi.stubGlobal("fetch", falso);
  return falso;
}
afterEach(() => vi.unstubAllGlobals());

describe("lo que la persona puede abrir", () => {
  it.each<[string, () => Response, () => Response, ServiciosComunes]>([
    ["tramita", () => yo(false, "nc"), () => json([{}]), { tablero: true, catalogo: true }],
    ["administra", () => yo(true), () => json([{}]), { tablero: true, catalogo: true }],
    ["solo catálogo", () => json({}, 403), () => json([{}]), { tablero: false, catalogo: true }],
    ["solo tablero", () => yo(false, "nc"), () => json([]), { tablero: true, catalogo: false }],
    ["ninguno, 200", () => yo(false), () => json([]), SIN_SERVICIOS],
    ["ninguno, 403", () => json({}, 403), () => json({}, 403), SIN_SERVICIOS],
  ])("%s", async (_caso, elTablero, losCatalogos, esperado) => {
    servicio((url) => (url === YO ? elTablero() : losCatalogos()));
    expect(await consultarServicios()).toEqual(esperado);
  });

  it("una sola pregunta de cada, de fondo y sin seguir redirecciones", async () => {
    const falso = servicio(() => json({}, 502));
    await consultarServicios();
    expect(falso.mock.calls.map(([url]) => url).sort()).toEqual([CATALOGOS, YO]);
    for (const [, init] of falso.mock.calls) {
      expect(init).toMatchObject({
        redirect: "error",
        headers: { "x-peticion-de-fondo": "1" },
      });
    }
  });
});

describe("si el servicio no está o no contesta bien, no hay entradas y nunca es un error", () => {
  it.each<[string, Contesta]>([
    ...[401, 403, 404, 500, 502, 504].map((estado): [string, Contesta] => [
      `${estado}`,
      () => json({ error: "No" }, estado),
    ]),
    ["un rechazo con datos dentro", (url) => json(url === YO ? DATOS : [{}], 403)],
    ["una página en vez de JSON", pagina],
    ["un JSON inesperado", () => json({ otra: "cosa" })],
    ["null", () => json(null)],
    ["la conexión falla", () => Promise.reject(new TypeError("fetch failed"))],
  ])("%s", async (_caso, contesta) => {
    servicio(contesta);
    await expect(consultarServicios()).resolves.toEqual(SIN_SERVICIOS);
  });

  it("no contesta: se deja de esperar al llegar al límite", async () => {
    servicio(
      (_url, { signal }) =>
        new Promise((_bien, mal) => signal?.addEventListener("abort", () => mal(signal.reason))),
    );
    await expect(consultarServicios(20)).resolves.toEqual(SIN_SERVICIOS);
  });
});

describe("el menú", () => {
  const me: Me = {
    ahora: "2030-03-01T10:00:00.000Z",
    usuario: { id: 1, email: "p1@ejemplo.invalid", nombre: "Persona 1", cargo: "" },
    esAdmin: false,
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
          createElement(Cabecera, { me: { ...me, suplantacion }, servicios }),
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
