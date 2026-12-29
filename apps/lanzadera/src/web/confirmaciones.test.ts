import type { ConfirmacionPendiente } from "@dys/ui/Campana";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../shared/auth";
import { ApiError } from "./api";
import {
  APLICACIONES_CON_CONFIRMACIONES,
  aplicacionesConConfirmaciones,
  baseDeConfirmacion,
  consultaDeConfirmaciones,
  fetchConfirmaciones,
  INTERVALO_CONFIRMACIONES_MS,
  mensajeErrorConfirmacion,
  PLAZO_CONFIRMACIONES_MS,
  resolverConfirmacion,
} from "./confirmaciones";

const permisos = {} as Me["aplicaciones"][number]["permisos"];
const app = (clave: string, url: string | null) => ({
  clave,
  nombre: clave,
  descripcion: "",
  permisos,
  url,
});

const meBase = (
  extra: Partial<Pick<Me, "usuario" | "aplicaciones" | "suplantacion">> = {},
): Pick<Me, "usuario" | "aplicaciones" | "suplantacion"> => ({
  usuario: { id: 10, email: "persona@example.com", nombre: "Persona Prueba", cargo: "Técnico" },
  aplicaciones: [app("expedientes", "/expedientes/")],
  suplantacion: null,
  ...extra,
});

const SUPLANTACION: NonNullable<Me["suplantacion"]> = {
  actor: { id: 1, nombre: "Admin Prueba" },
  sujeto: { id: 10, nombre: "Persona Prueba" },
  motivo: "Revisión",
  finPrevisto: "2030-01-01T00:00:00.000Z",
  modo: "ver",
};

const ITEM_SERVIDOR = {
  id: 7,
  aplicacion: "expedientes",
  tareaId: 12,
  texto: "Cerrar la tarea #12 solicitada con su token personal.",
  creadoEn: "2026-12-29T10:00:00.000Z",
  caducaEn: "2026-12-29T10:15:00.000Z",
};

const ITEM_CAMPANA: ConfirmacionPendiente = {
  clave: "tablero:7",
  id: 7,
  aplicacion: "expedientes",
  texto: ITEM_SERVIDOR.texto,
  creadoEn: ITEM_SERVIDOR.creadoEn,
  caducaEn: ITEM_SERVIDOR.caducaEn,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("aplicacionesConConfirmaciones", () => {
  it("incluye el tablero cuando el servicio está disponible y no hay suplantación", () => {
    expect(aplicacionesConConfirmaciones(meBase(), { tablero: true })).toEqual([
      { clave: "tablero", base: "/desarrollo" },
    ]);
  });

  it("no sondea el tablero cuando el servicio no está disponible o la persona no tiene acceso", () => {
    expect(aplicacionesConConfirmaciones(meBase(), { tablero: false })).toEqual([]);
  });

  it("no sondea ninguna aplicación durante una suplantación", () => {
    expect(
      aplicacionesConConfirmaciones(meBase({ suplantacion: SUPLANTACION }), { tablero: true }),
    ).toEqual([]);
  });

  it("soporta futuras aplicaciones del catálogo solo si tienen web y la persona tiene acceso", () => {
    const catalogo = [
      ...APLICACIONES_CON_CONFIRMACIONES,
      { clave: "expedientes", base: "/expedientes" },
      { clave: "nc", base: "/nc" },
    ];
    expect(
      aplicacionesConConfirmaciones(
        meBase({ aplicaciones: [app("expedientes", "/expedientes/"), app("nc", null)] }),
        { tablero: true },
        catalogo,
      ).map((a) => a.clave),
    ).toEqual(["tablero", "expedientes"]);
  });
});

describe("fetchConfirmaciones", () => {
  it("sondea de fondo con x-peticion-de-fondo: 1, same-origin, no-store y plazo de 3 s", async () => {
    const fetchFalso = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ confirmaciones: [ITEM_SERVIDOR] }),
    );
    vi.stubGlobal("fetch", fetchFalso);

    const resultado = await fetchConfirmaciones({
      suplantando: false,
      aplicaciones: APLICACIONES_CON_CONFIRMACIONES,
    });

    expect(resultado).toEqual([ITEM_CAMPANA]);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFalso.mock.calls[0] ?? [];
    expect(url).toBe("/desarrollo/api/confirmaciones");
    expect(init?.method ?? "GET").toBe("GET");
    expect(init?.credentials).toBe("same-origin");
    expect(init?.cache).toBe("no-store");
    expect(init?.headers).toEqual({ "x-peticion-de-fondo": "1" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(PLAZO_CONFIRMACIONES_MS).toBe(3_000);
  });

  it("devuelve [] sin llamar a fetch cuando hay suplantación activa", async () => {
    const fetchFalso = vi.fn();
    vi.stubGlobal("fetch", fetchFalso);

    const resultado = await fetchConfirmaciones({
      suplantando: true,
      aplicaciones: APLICACIONES_CON_CONFIRMACIONES,
    });

    expect(resultado).toEqual([]);
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it.each([
    ["403", () => vi.fn(async () => Response.json({ error: "Sin acceso" }, { status: 403 }))],
    ["404", () => vi.fn(async () => Response.json({ error: "No existe" }, { status: 404 }))],
    ["500", () => vi.fn(async () => Response.json({ error: "Fallo" }, { status: 500 }))],
    ["error de red", () => vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")))],
    ["respuesta no JSON", () => vi.fn(async () => new Response("<html>", { status: 200 }))],
    ["esquema inválido", () => vi.fn(async () => Response.json({ otraCosa: true }))],
  ])("falla de forma suave con %s devolviendo []", async (_caso, crearFetch) => {
    vi.stubGlobal("fetch", crearFetch());
    const resultado = await fetchConfirmaciones({
      suplantando: false,
      aplicaciones: APLICACIONES_CON_CONFIRMACIONES,
    });
    expect(resultado).toEqual([]);
  });

  it("el fallo o tiempo agotado de una aplicación no impide mostrar las confirmaciones de otra", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/desarrollo/api/confirmaciones") {
          return Response.json({ confirmaciones: [ITEM_SERVIDOR] });
        }
        return new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(init.signal?.reason));
        });
      }),
    );

    const resultado = await fetchConfirmaciones({
      suplantando: false,
      aplicaciones: [
        { clave: "tablero", base: "/desarrollo" },
        { clave: "lenta", base: "/lenta" },
      ],
      plazoMs: 50,
    });

    expect(resultado).toEqual([ITEM_CAMPANA]);
  });
});

describe("resolverConfirmacion y manejo de errores", () => {
  it("resuelve la ruta base a partir del prefijo de clave aunque item.aplicacion sea otra", () => {
    expect(baseDeConfirmacion("tablero:7")).toBe("/desarrollo");
    expect(baseDeConfirmacion("desconocida:7")).toBeNull();
  });

  it("envía POST a confirmar y rechazar con credenciales del mismo origen y sin cabecera de fondo", async () => {
    const fetchFalso = vi.fn(
      async (_url: string, _init?: RequestInit) => new Response(null, { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchFalso);

    await resolverConfirmacion(ITEM_CAMPANA, "confirmar");
    await resolverConfirmacion(ITEM_CAMPANA, "rechazar");

    expect(fetchFalso).toHaveBeenCalledTimes(2);
    const [urlConfirmar, initConfirmar] = fetchFalso.mock.calls[0] ?? [];
    expect(urlConfirmar).toBe("/desarrollo/api/confirmaciones/7/confirmar");
    expect(initConfirmar?.method).toBe("POST");
    expect(initConfirmar?.credentials).toBe("same-origin");
    expect(initConfirmar?.cache).toBe("no-store");
    expect(initConfirmar?.headers).toBeUndefined();

    const [urlRechazar, initRechazar] = fetchFalso.mock.calls[1] ?? [];
    expect(urlRechazar).toBe("/desarrollo/api/confirmaciones/7/rechazar");
    expect(initRechazar?.method).toBe("POST");
    expect(initRechazar?.credentials).toBe("same-origin");
  });

  it("propaga ApiError en 409 y 410 y traduce el mensaje al castellano formal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: "La confirmación ha caducado.", codigo: "confirmacion_caducada" },
          { status: 410 },
        ),
      ),
    );

    let capturado: unknown;
    try {
      await resolverConfirmacion(ITEM_CAMPANA, "confirmar");
    } catch (error) {
      capturado = error;
    }

    expect(capturado).toBeInstanceOf(ApiError);
    expect((capturado as ApiError).status).toBe(410);
    expect(mensajeErrorConfirmacion(capturado, "confirmar")).toBe("La confirmación ha caducado.");
  });

  it("usa mensajes de respaldo por código o estado HTTP cuando el servidor no envía texto error", () => {
    expect(
      mensajeErrorConfirmacion(
        new ApiError(410, "Error 410", { codigo: "confirmacion_caducada" }),
        "confirmar",
      ),
    ).toBe("La solicitud de confirmación ha caducado.");

    expect(
      mensajeErrorConfirmacion(
        new ApiError(409, "Error 409", { codigo: "confirmacion_obsoleta" }),
        "confirmar",
      ),
    ).toBe("La solicitud ya no está vigente porque el dato ha cambiado.");

    expect(mensajeErrorConfirmacion(new ApiError(410, "Error 410", null), "confirmar")).toBe(
      "La solicitud de confirmación ha caducado.",
    );

    expect(mensajeErrorConfirmacion(new ApiError(409, "Error 409", null), "rechazar")).toBe(
      "La solicitud ya no está vigente porque el dato ha cambiado.",
    );

    expect(mensajeErrorConfirmacion(new Error("red"), "confirmar")).toBe(
      "No se ha podido confirmar la solicitud. Inténtelo de nuevo.",
    );

    expect(mensajeErrorConfirmacion(new Error("red"), "rechazar")).toBe(
      "No se ha podido rechazar la solicitud. Inténtelo de nuevo.",
    );
  });
});

describe("consultaDeConfirmaciones", () => {
  it("se configura con sondeo cada 60 s, sin reintentos y desactivada durante suplantación", () => {
    const normal = consultaDeConfirmaciones(meBase(), { tablero: true });
    expect(normal.enabled).toBe(true);
    expect(normal.refetchInterval).toBe(INTERVALO_CONFIRMACIONES_MS);
    expect(INTERVALO_CONFIRMACIONES_MS).toBe(60_000);
    expect(normal.retry).toBe(false);
    expect(normal.gcTime).toBe(0);

    const suplantada = consultaDeConfirmaciones(meBase({ suplantacion: SUPLANTACION }), {
      tablero: true,
    });
    expect(suplantada.enabled).toBe(false);
    expect(suplantada.queryKey).not.toEqual(normal.queryKey);

    const sinTablero = consultaDeConfirmaciones(meBase(), { tablero: false });
    expect(sinTablero.enabled).toBe(false);
  });
});
