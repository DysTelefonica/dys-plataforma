import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../shared/auth";
import { anadirHito, fetchAvisos, fetchMe, fetchTareas, vigilarRechazos } from "./api";
import { Banner } from "./Banner";
import { Cabecera } from "./Cabecera";

/* Con el pase, la sesión y la suplantación son de la Lanzadera: la web no ofrece las suyas. */

type Llamada = { url: string; init: RequestInit };
let llamadas: Llamada[];
let respuesta: () => Response;

const rechazo = (status: number, cabeceras: Record<string, string> = {}) =>
  new Response('{"error":"Motivo"}', { status, headers: cabeceras });

beforeEach(() => {
  llamadas = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    llamadas.push({ url, init });
    return respuesta();
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("quién ha entrado", () => {
  it("un 401 del inicio de sesión provisional es «sin sesión»", async () => {
    respuesta = () => rechazo(401, { "x-inicio-de-sesion": "provisional" });
    expect(await fetchMe()).toBeNull();
  });

  it("cualquier otro 401 es un error: no hay inicio de sesión que enseñar", async () => {
    respuesta = () => rechazo(401);
    await expect(fetchMe()).rejects.toMatchObject({ status: 401, message: "Motivo" });
  });
});

describe("peticiones", () => {
  it("solo el sondeo de los avisos se marca como petición de fondo", async () => {
    respuesta = () => rechazo(500);
    await expect(fetchAvisos()).rejects.toThrow();
    await expect(fetchTareas()).rejects.toThrow();
    expect(llamadas.map((l) => new Headers(l.init.headers).get("x-peticion-de-fondo"))).toEqual([
      "1",
      null,
    ]);
  });

  it("cuenta cada rechazo a quien los vigila, hasta que deja de hacerlo", async () => {
    const vistos: [number, boolean][] = [];
    const dejar = vigilarRechazos((status, escritura) => vistos.push([status, escritura]));
    const cuerpo = { descripcion: "x", fecha: "2026-05-04", finGarantia: "", importe: null };
    for (const status of [401, 403, 428]) {
      respuesta = () => rechazo(status);
      await expect(anadirHito(7, cuerpo, true)).rejects.toThrow("Motivo");
    }
    // Una lectura rechazada se distingue: volver a pedir `/api/me` porque ella misma da 403 no acabaría nunca.
    respuesta = () => rechazo(403);
    await expect(fetchMe()).rejects.toThrow("Motivo");
    dejar();
    await expect(anadirHito(7, cuerpo, true)).rejects.toThrow("Motivo");
    expect(vistos).toEqual([
      [401, true],
      [403, true],
      [428, true],
      [403, false],
    ]);
  });
});

const ME: Me = {
  ahora: "2026-12-24T10:00:00.000Z",
  usuario: { id: "2", nombre: "Persona Vista" },
  perfil: "Tramitación",
  esAdmin: true,
  porLanzadera: true,
  suplantacion: null,
};
const pintar = (elemento: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(MemoryRouter, null, elemento),
    ),
  );

describe("cabecera", () => {
  it("con el pase vuelve a la Lanzadera; sin él, cierra sesión y enseña Personas", () => {
    const conPase = pintar(createElement(Cabecera, { me: ME }));
    expect(conPase).toContain('<a href="/">Volver a la Lanzadera</a>');
    expect(conPase).not.toMatch(/Cerrar sesión|Personas/);
    const provisional = pintar(createElement(Cabecera, { me: { ...ME, porLanzadera: false } }));
    expect(provisional).toMatch(/Personas.*Cerrar sesión/s);
    expect(provisional).not.toContain("Lanzadera");
  });
});

describe("franja de suplantación", () => {
  const franja = (modo: "ver" | "actuar", porLanzadera: boolean) =>
    pintar(
      createElement(Banner, {
        suplantacion: {
          actor: { id: "1", nombre: "Admin Real" },
          sujeto: { id: "2", nombre: "Persona Vista" },
          modo,
          ...(!porLanzadera && {
            motivo: "Revisar una duda",
            finPrevisto: "2026-12-24T10:15:00.000Z",
          }),
        },
        ahora: ME.ahora,
        porLanzadera,
        onSalida: () => {},
        onCaducada: () => {},
      }),
    );

  it.each([
    ["ver", "Salir o actuar desde la Lanzadera"],
    ["actuar", "Salir desde la Lanzadera"],
  ] as const)("con el pase, en modo %s solo lleva a la Lanzadera", (modo, texto) => {
    const html = franja(modo, true);
    expect(html).toContain(`<a class="vexit" href="/">${texto}</a>`);
    expect(html).not.toMatch(/<button|Motivo|quedan|Personas/);
  });

  it("sin el pase conserva sus botones, el motivo y la cuenta atrás", () => {
    const html = franja("ver", false);
    expect(html).toMatch(/Motivo: <b>Revisar una duda.*quedan.*Actuar como Persona.*Salir/s);
    expect(html).toContain("Personas");
    expect(html).not.toContain("Lanzadera");
  });
});
