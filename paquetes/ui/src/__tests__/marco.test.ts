import { afterEach, describe, expect, it, vi } from "vitest";
import { consultarMarco } from "../marco";

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status });
const APP = { clave: "expedientes", nombre: "Expedientes", url: "/expedientes/", estado: "web" };
const ACCESS = { clave: "riesgos", nombre: "Riesgos", url: null, estado: "access" };
const MARCO = {
  persona: { nombre: "Persona Ejemplo", cargo: "Tramitadora" },
  aplicaciones: [APP, ACCESS],
  suplantacion: null,
};

type Contesta = (url: string, init: RequestInit) => Response | Promise<Response>;
function servicio(contesta: Contesta) {
  const falso = vi.fn(async (url: string, init: RequestInit) => contesta(url, init));
  vi.stubGlobal("fetch", falso);
  return falso;
}
afterEach(() => vi.unstubAllGlobals());

describe("la petición", () => {
  it("va a la raíz del dominio, con la sesión, de fondo y sin seguir redirecciones", async () => {
    const falso = servicio(() => json(MARCO));
    await consultarMarco();
    expect(falso).toHaveBeenCalledTimes(1);
    const [url, init] = falso.mock.calls[0] ?? [];
    expect(url).toBe("/api/marco");
    expect(init).toMatchObject({
      credentials: "same-origin",
      redirect: "error",
      headers: { "x-peticion-de-fondo": "1" },
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("devuelve lo que cuenta la Lanzadera", async () => {
    servicio(() => json(MARCO));
    expect(await consultarMarco()).toEqual(MARCO);
  });

  it("en una suplantación, trae el modo, la persona vista y el fin", async () => {
    const suplantacion = {
      modo: "ver",
      nombre: "Persona Vista",
      finPrevisto: "2026-12-14T10:30:00.000Z",
    };
    servicio(() => json({ ...MARCO, suplantacion }));
    expect((await consultarMarco())?.suplantacion).toEqual(suplantacion);
  });
});

describe("cualquier fallo es null, sin lanzar ni escribir en consola", () => {
  it.each<[string, Contesta]>([
    ...[401, 403, 404, 500, 502, 504].map((estado): [string, Contesta] => [
      `${estado}`,
      () => json(MARCO, estado),
    ]),
    [
      "una página en vez de JSON",
      () =>
        new Response("<!doctype html><title>x</title>", {
          headers: { "content-type": "text/html" },
        }),
    ],
    ["null", () => json(null)],
    ["una lista", () => json([])],
    ["sin aplicaciones", () => json({ persona: MARCO.persona })],
    ["aplicaciones que no es una lista", () => json({ ...MARCO, aplicaciones: {} })],
    ["sin persona", () => json({ aplicaciones: [APP] })],
    ["persona sin nombre", () => json({ ...MARCO, persona: { cargo: "x" } })],
    ["suplantación mal formada", () => json({ ...MARCO, suplantacion: { modo: "otro" } })],
    ["la conexión falla", () => Promise.reject(new TypeError("fetch failed"))],
  ])("%s", async (_caso, contesta) => {
    servicio(contesta);
    const consola = ["log", "info", "warn", "error", "debug"].map((m) =>
      vi.spyOn(console, m as "log").mockImplementation(() => {}),
    );
    await expect(consultarMarco()).resolves.toBeNull();
    for (const espia of consola) expect(espia).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("no contesta: se deja de esperar al llegar al límite", async () => {
    servicio(
      (_url, { signal }) =>
        new Promise((_bien, mal) => signal?.addEventListener("abort", () => mal(signal.reason))),
    );
    await expect(consultarMarco(20)).resolves.toBeNull();
  });

  it("el límite por defecto es de 3 segundos", async () => {
    const temporizador = vi.spyOn(AbortSignal, "timeout");
    servicio(() => json(MARCO));
    await consultarMarco();
    expect(temporizador).toHaveBeenCalledWith(3_000);
    temporizador.mockRestore();
  });
});

describe("compatibilidad entre versiones publicadas por separado", () => {
  it("ignora los campos desconocidos", async () => {
    servicio(() =>
      json({
        ...MARCO,
        nuevo: 1,
        persona: { ...MARCO.persona, otro: "x" },
        aplicaciones: [{ ...APP, color: "rojo" }],
      }),
    );
    expect(await consultarMarco()).toEqual({ ...MARCO, aplicaciones: [APP] });
  });

  it("un campo opcional que falta no la hace fallar", async () => {
    servicio(() =>
      json({
        persona: { nombre: "Persona Ejemplo" },
        aplicaciones: [{ clave: "hps", nombre: "HPS" }],
      }),
    );
    expect(await consultarMarco()).toEqual({
      persona: { nombre: "Persona Ejemplo", cargo: "" },
      aplicaciones: [{ clave: "hps", nombre: "HPS", url: null, estado: "access" }],
      suplantacion: null,
    });
  });

  it("descarta la aplicación mal formada sin tirar las demás", async () => {
    servicio(() =>
      json({
        ...MARCO,
        aplicaciones: [
          null,
          "x",
          3,
          { clave: "a" },
          { nombre: "b" },
          { clave: 1, nombre: "c" },
          APP,
        ],
      }),
    );
    expect((await consultarMarco())?.aplicaciones).toEqual([APP]);
  });

  it("el estado sale de la dirección, no de lo que diga una versión futura", async () => {
    servicio(() =>
      json({
        ...MARCO,
        aplicaciones: [
          { ...APP, estado: "otro" },
          { ...ACCESS, estado: "web" },
        ],
      }),
    );
    expect((await consultarMarco())?.aplicaciones.map((a) => a.estado)).toEqual(["web", "access"]);
  });
});

describe("la dirección de una aplicación", () => {
  it.each<[string, unknown, string | null]>([
    ["una ruta de este sitio", "/hps/", "/hps/"],
    ["una dirección https", "https://hps.ejemplo.invalid/", "https://hps.ejemplo.invalid/"],
    ["javascript:", "javascript:alert(1)", null],
    ["JavaScript: en mayúsculas", "JaVaScRiPt:alert(1)", null],
    ["//otro sitio", "//otro.invalid/", null],
    ["/\\otro sitio", "/\\otro.invalid/", null],
    ["http sin cifrar", "http://hps.ejemplo.invalid/", null],
    ["data:", "data:text/html,x", null],
    ["una ruta relativa", "hps/", null],
    ["con espacios o saltos", "/hps/\n/x", null],
    ["vacía", "", null],
    ["no es un texto", 5, null],
  ])("%s", async (_caso, url, esperada) => {
    servicio(() => json({ ...MARCO, aplicaciones: [{ ...APP, url }] }));
    const app = (await consultarMarco())?.aplicaciones[0];
    expect(app?.url).toBe(esperada);
    expect(app?.estado).toBe(esperada ? "web" : "access");
  });
});
