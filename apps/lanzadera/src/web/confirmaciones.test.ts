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
  extra: Partial<Pick<Me, "usuario" | "aplicaciones" | "esAdmin" | "suplantacion">> = {},
): Pick<Me, "usuario" | "aplicaciones" | "esAdmin" | "suplantacion"> => ({
  usuario: { id: 10, email: "persona@example.com", nombre: "Persona Prueba", cargo: "Técnico" },
  aplicaciones: [app("expedientes", "/expedientes/")],
  esAdmin: false,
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

const ITEM_LANZADERA_SERVIDOR = {
  id: 3,
  aplicacion: "Lanzadera",
  texto: "Registrar a «Persona Nueva» (nueva@example.com) en la Lanzadera mediante su asistente.",
  creadoEn: "2026-12-29T10:00:00.000Z",
  caducaEn: "2026-12-29T10:30:00.000Z",
};

const ITEM_CAMPANA: ConfirmacionPendiente = {
  clave: "tablero:7",
  id: 7,
  aplicacion: "expedientes",
  texto: ITEM_SERVIDOR.texto,
  creadoEn: ITEM_SERVIDOR.creadoEn,
  caducaEn: ITEM_SERVIDOR.caducaEn,
};

const ITEM_CAMPANA_LANZADERA: ConfirmacionPendiente = {
  clave: "lanzadera:3",
  id: 3,
  aplicacion: "Lanzadera",
  texto: ITEM_LANZADERA_SERVIDOR.texto,
  creadoEn: ITEM_LANZADERA_SERVIDOR.creadoEn,
  caducaEn: ITEM_LANZADERA_SERVIDOR.caducaEn,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("aplicacionesConConfirmaciones", () => {
  it("incluye solo el tablero para una persona no administradora cuando el servicio está disponible", () => {
    expect(aplicacionesConConfirmaciones(meBase(), { tablero: true })).toEqual([
      { clave: "tablero", base: "/desarrollo" },
    ]);
  });

  it("incluye la Lanzadera para una persona administradora incluso sin tablero", () => {
    expect(aplicacionesConConfirmaciones(meBase({ esAdmin: true }), { tablero: false })).toEqual([
      { clave: "lanzadera", base: "" },
    ]);
    expect(aplicacionesConConfirmaciones(meBase({ esAdmin: true }), { tablero: true })).toEqual([
      { clave: "lanzadera", base: "" },
      { clave: "tablero", base: "/desarrollo" },
    ]);
  });

  it("no sondea el tablero ni la Lanzadera para una persona no administradora sin tablero", () => {
    expect(aplicacionesConConfirmaciones(meBase(), { tablero: false })).toEqual([]);
  });

  it("no sondea ninguna aplicación durante una suplantación, tampoco para personas administradoras", () => {
    expect(
      aplicacionesConConfirmaciones(meBase({ esAdmin: true, suplantacion: SUPLANTACION }), {
        tablero: true,
      }),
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
    const fetchFalso = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === "/api/confirmaciones") {
        return Response.json({ confirmaciones: [ITEM_LANZADERA_SERVIDOR] });
      }
      return Response.json({ confirmaciones: [ITEM_SERVIDOR] });
    });
    vi.stubGlobal("fetch", fetchFalso);

    const resultado = await fetchConfirmaciones({
      suplantando: false,
      aplicaciones: APLICACIONES_CON_CONFIRMACIONES,
    });

    expect(resultado).toEqual([ITEM_CAMPANA_LANZADERA, ITEM_CAMPANA]);
    expect(fetchFalso).toHaveBeenCalledTimes(2);
    const [urlLanzadera, initLanzadera] = fetchFalso.mock.calls[0] ?? [];
    expect(urlLanzadera).toBe("/api/confirmaciones");
    expect(initLanzadera?.method ?? "GET").toBe("GET");
    expect(initLanzadera?.credentials).toBe("same-origin");
    expect(initLanzadera?.cache).toBe("no-store");
    expect(initLanzadera?.headers).toEqual({ "x-peticion-de-fondo": "1" });
    expect(initLanzadera?.signal).toBeInstanceOf(AbortSignal);
    const [urlTablero] = fetchFalso.mock.calls[1] ?? [];
    expect(urlTablero).toBe("/desarrollo/api/confirmaciones");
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
  it("resuelve la ruta base a partir del prefijo de clave, incluida la cadena vacía de la Lanzadera", () => {
    expect(baseDeConfirmacion("lanzadera:3")).toBe("");
    expect(baseDeConfirmacion("tablero:7")).toBe("/desarrollo");
    expect(baseDeConfirmacion("desconocida:7")).toBeNull();
  });

  it("envía POST a confirmar y rechazar en la propia Lanzadera (base vacía) y en el tablero", async () => {
    const fetchFalso = vi.fn(
      async (_url: string, _init?: RequestInit) => new Response(null, { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchFalso);

    await resolverConfirmacion(ITEM_CAMPANA_LANZADERA, "confirmar");
    await resolverConfirmacion(ITEM_CAMPANA_LANZADERA, "rechazar");
    await resolverConfirmacion(ITEM_CAMPANA, "confirmar");
    await resolverConfirmacion(ITEM_CAMPANA, "rechazar");

    expect(fetchFalso).toHaveBeenCalledTimes(4);
    expect(fetchFalso.mock.calls[0]?.[0]).toBe("/api/confirmaciones/3/confirmar");
    expect(fetchFalso.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(fetchFalso.mock.calls[0]?.[1]?.credentials).toBe("same-origin");
    expect(fetchFalso.mock.calls[0]?.[1]?.cache).toBe("no-store");
    expect(fetchFalso.mock.calls[0]?.[1]?.headers).toBeUndefined();

    expect(fetchFalso.mock.calls[1]?.[0]).toBe("/api/confirmaciones/3/rechazar");

    const [urlConfirmar, initConfirmar] = fetchFalso.mock.calls[2] ?? [];
    expect(urlConfirmar).toBe("/desarrollo/api/confirmaciones/7/confirmar");
    expect(initConfirmar?.method).toBe("POST");
    expect(initConfirmar?.credentials).toBe("same-origin");
    expect(initConfirmar?.cache).toBe("no-store");
    expect(initConfirmar?.headers).toBeUndefined();

    const [urlRechazar, initRechazar] = fetchFalso.mock.calls[3] ?? [];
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

    const adminSinTablero = consultaDeConfirmaciones(meBase({ esAdmin: true }), { tablero: false });
    expect(adminSinTablero.enabled).toBe(true);
    expect(adminSinTablero.queryKey).not.toEqual(normal.queryKey);

    const suplantada = consultaDeConfirmaciones(
      meBase({ esAdmin: true, suplantacion: SUPLANTACION }),
      { tablero: true },
    );
    expect(suplantada.enabled).toBe(false);
    expect(suplantada.queryKey).not.toEqual(normal.queryKey);

    const sinTablero = consultaDeConfirmaciones(meBase(), { tablero: false });
    expect(sinTablero.enabled).toBe(false);
  });
});
