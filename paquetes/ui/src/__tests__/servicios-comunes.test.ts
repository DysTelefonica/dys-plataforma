import { afterEach, describe, expect, it, vi } from "vitest";
import {
  consultarServicios,
  consultarTablero,
  type ServiciosComunes,
  SIN_SERVICIOS,
} from "../servicios-comunes";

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

describe("el tablero de una aplicación", () => {
  it.each<[string, () => Response, boolean]>([
    ["lo tramita", () => yo(false, "nc", "expedientes"), true],
    ["administra y el tablero la conoce", () => yo(true, "expedientes"), true],
    ["administra y el tablero no la conoce", () => yo(true, "nc"), false],
    ["tramita otra", () => yo(false, "nc"), false],
    ["el servicio lo rechaza", () => json({}, 403), false],
    ["una lista rara", () => json({ adminGeneral: false, aplicaciones: [null, "x", 1] }), false],
  ])("%s", async (_caso, contesta, esperado) => {
    const falso = servicio(contesta);
    expect(await consultarTablero("expedientes")).toBe(esperado);
    expect(falso.mock.calls.map(([url]) => url)).toEqual([YO]);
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
