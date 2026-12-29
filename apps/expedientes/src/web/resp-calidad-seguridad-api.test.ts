import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  anadirResponsableCalidadSeguridad,
  confirmacionCambioPrincipal,
  promoverResponsablePrincipal,
  quitarResponsableCalidadSeguridad,
} from "./api";
import { candidatosDisponibles } from "./resp-calidad-seguridad";

type Llamada = { url: string; init: RequestInit };
let llamadas: Llamada[];

beforeEach(() => {
  llamadas = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    llamadas.push({ url, init });
    return new Response(null, { status: 204 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const cabeceras = (l: Llamada | undefined) => (l?.init.headers ?? {}) as Record<string, string>;

describe("anadirResponsableCalidadSeguridad", () => {
  it("envía POST a /entidades/calidad y /entidades/seguridad con X-Confirmar-Actuar solo si actúa", async () => {
    await anadirResponsableCalidadSeguridad(42, "calidad", { idUsuario: 900003 }, true);
    await anadirResponsableCalidadSeguridad(
      42,
      "seguridad",
      { idUsuario: 900007, esPrincipal: false },
      false,
    );
    await anadirResponsableCalidadSeguridad(
      42,
      "calidad",
      { idUsuario: 900004, esPrincipal: true, confirmarCambioPrincipal: true },
      false,
    );
    expect(llamadas.map((l) => [l.url, l.init.method, l.init.body])).toEqual([
      ["/api/expedientes/42/entidades/calidad", "POST", JSON.stringify({ idUsuario: 900003 })],
      [
        "/api/expedientes/42/entidades/seguridad",
        "POST",
        JSON.stringify({ idUsuario: 900007, esPrincipal: false }),
      ],
      [
        "/api/expedientes/42/entidades/calidad",
        "POST",
        JSON.stringify({ idUsuario: 900004, esPrincipal: true, confirmarCambioPrincipal: true }),
      ],
    ]);
    expect(cabeceras(llamadas[0])["X-Confirmar-Actuar"]).toBe("1");
    expect(cabeceras(llamadas[1])["X-Confirmar-Actuar"]).toBeUndefined();
  });

  it("preserva el 409 con requiereConfirmacion y nombrePrincipalActual en ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(
          JSON.stringify({
            error:
              "Ya hay un responsable principal: Tramitadora 01. ¿Quieres que este pase a ser el principal?",
            requiereConfirmacion: true,
            nombrePrincipalActual: "Tramitadora 01",
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
    );
    let capturado: unknown;
    try {
      await anadirResponsableCalidadSeguridad(
        42,
        "calidad",
        { idUsuario: 900004, esPrincipal: true },
        false,
      );
    } catch (error) {
      capturado = error;
    }
    expect(capturado).toBeInstanceOf(ApiError);
    expect(confirmacionCambioPrincipal(capturado)).toEqual({
      requiereConfirmacion: true,
      error:
        "Ya hay un responsable principal: Tramitadora 01. ¿Quieres que este pase a ser el principal?",
      nombrePrincipalActual: "Tramitadora 01",
    });
  });
});

describe("promoverResponsablePrincipal", () => {
  it("envía PATCH a /entidades/{calidad,seguridad}/:registroId/principal", async () => {
    await promoverResponsablePrincipal(42, "calidad", 15, false, false);
    await promoverResponsablePrincipal(42, "seguridad", 19, true, true);
    expect(llamadas.map((l) => [l.url, l.init.method, l.init.body])).toEqual([
      ["/api/expedientes/42/entidades/calidad/15/principal", "PATCH", JSON.stringify({})],
      [
        "/api/expedientes/42/entidades/seguridad/19/principal",
        "PATCH",
        JSON.stringify({ confirmarCambioPrincipal: true }),
      ],
    ]);
    expect(cabeceras(llamadas[0])["X-Confirmar-Actuar"]).toBeUndefined();
    expect(cabeceras(llamadas[1])["X-Confirmar-Actuar"]).toBe("1");
  });
});

describe("quitarResponsableCalidadSeguridad", () => {
  it("envía DELETE a /entidades/{calidad,seguridad}/:registroId", async () => {
    await quitarResponsableCalidadSeguridad(42, "calidad", 15, true);
    await quitarResponsableCalidadSeguridad(42, "seguridad", 19, false);
    expect(llamadas.map((l) => [l.url, l.init.method])).toEqual([
      ["/api/expedientes/42/entidades/calidad/15", "DELETE"],
      ["/api/expedientes/42/entidades/seguridad/19", "DELETE"],
    ]);
    expect(cabeceras(llamadas[0])["X-Confirmar-Actuar"]).toBe("1");
    expect(cabeceras(llamadas[1])["X-Confirmar-Actuar"]).toBeUndefined();
  });
});

describe("confirmacionCambioPrincipal", () => {
  it("devuelve null ante errores que no son 409 con requiereConfirmacion", () => {
    expect(
      confirmacionCambioPrincipal(new ApiError(409, "Duplicado", { error: "Duplicado" })),
    ).toBeNull();
    expect(
      confirmacionCambioPrincipal(
        new ApiError(400, "Falta indicar", { requiereConfirmacion: true }),
      ),
    ).toBeNull();
    expect(confirmacionCambioPrincipal(new Error("red"))).toBeNull();
  });
});

describe("candidatosDisponibles", () => {
  it("excluye a los usuarios ya asignados manteniendo el orden del combo", () => {
    const opciones = [
      { id: 900003, nombre: "Tramitadora 01" },
      { id: 900004, nombre: "Tramitadora 02" },
      { id: 900005, nombre: "Tramitadora 03" },
    ];
    const filas = [{ id: 1, idUsuario: 900004, nombre: "Tramitadora 02", esPrincipal: true }];
    expect(candidatosDisponibles(opciones, filas)).toEqual([
      { id: 900003, nombre: "Tramitadora 01" },
      { id: 900005, nombre: "Tramitadora 03" },
    ]);
  });

  it("devuelve todas las opciones si no hay filas asignadas", () => {
    const opciones = [{ id: 900003, nombre: "Tramitadora 01" }];
    expect(candidatosDisponibles(opciones, [])).toEqual(opciones);
  });
});
