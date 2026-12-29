import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../shared/auth";
import { PLAZO_RESUMEN_REAL_MS, resumenRealSchema } from "../shared/resumen";
import { fetchResumen, fetchResumenReal } from "./api";
import {
  aplicacionesReales,
  type Lecturas,
  lecturaDeConsulta,
  ordenDeInicio,
  totalesReales,
} from "./resumen";

const permisos = {} as Me["aplicaciones"][number]["permisos"];
const app = (clave: string, url: string | null) => ({
  clave,
  nombre: clave,
  descripcion: "",
  permisos,
  url,
});

describe("qué aplicaciones se leen de verdad", () => {
  it("Expedientes y No Conformidades, si la persona puede abrirlas y tienen web, con su dirección exacta", () => {
    const reales = aplicacionesReales({
      aplicaciones: [app("hps", "/hps/"), app("nc", "/nc/"), app("expedientes", "/expedientes/")],
    });
    expect(reales).toEqual([
      { clave: "expedientes", ruta: "/expedientes/api/resumen", etiqueta: "tareas" },
      { clave: "nc", ruta: "/nc/api/resumen", etiqueta: "pendientes" },
    ]);
  });

  it("solo la que puede abrir: la otra no se pregunta", () => {
    expect(aplicacionesReales({ aplicaciones: [app("nc", "/nc/")] }).map((r) => r.clave)).toEqual([
      "nc",
    ]);
    expect(
      aplicacionesReales({ aplicaciones: [app("expedientes", "/expedientes/")] }).map(
        (r) => r.clave,
      ),
    ).toEqual(["expedientes"]);
  });

  it("nada si no está entre sus aplicaciones (no se pregunta, para no dejar rechazos)", () => {
    expect(aplicacionesReales({ aplicaciones: [app("hps", "/hps/"), app("nc", null)] })).toEqual(
      [],
    );
  });

  it("nada si solo está en Access", () => {
    expect(
      aplicacionesReales({ aplicaciones: [app("expedientes", null), app("nc", null)] }),
    ).toEqual([]);
  });

  it("una aplicación sin web no impide leer la otra", () => {
    expect(
      aplicacionesReales({ aplicaciones: [app("expedientes", null), app("nc", "/nc/")] }).map(
        (r) => r.clave,
      ),
    ).toEqual(["nc"]);
  });
});

describe("la respuesta de la aplicación", () => {
  const ok = { pendientes: 33, urgentes: 13, detalle: "Las listas son las del departamento." };

  it("acepta la forma y descarta lo que no conoce", () => {
    expect(resumenRealSchema.parse({ ...ok, otro: { x: 1 } })).toEqual(ok);
  });

  it.each([
    ["negativo", { ...ok, pendientes: -1 }],
    ["urgentes negativo", { ...ok, urgentes: -3 }],
    ["decimal", { ...ok, pendientes: 2.5 }],
    ["texto", { ...ok, pendientes: "33" }],
    ["sin detalle", { pendientes: 1, urgentes: 0 }],
    ["detalle vacío", { ...ok, detalle: "  " }],
    ["detalle enorme", { ...ok, detalle: "x".repeat(301) }],
    ["otra forma", { total: 3 }],
    ["una lista", [ok]],
    ["nada", null],
  ])("rechaza un número %s", (_caso, cuerpo) => {
    expect(resumenRealSchema.safeParse(cuerpo).success).toBe(false);
  });
});

describe("cómo se pide", () => {
  const responder = (cuerpo: unknown, status = 200) =>
    vi.fn(async (_url: string, _init?: RequestInit) => Response.json(cuerpo, { status }));
  afterEach(() => vi.unstubAllGlobals());

  it("GET a la dirección exacta, sin consulta, de fondo y con la sesión", async () => {
    const fetchFalso = responder({ pendientes: 33, urgentes: 13, detalle: "Detalle" });
    vi.stubGlobal("fetch", fetchFalso);
    expect(await fetchResumenReal("/expedientes/api/resumen")).toEqual({
      pendientes: 33,
      urgentes: 13,
      detalle: "Detalle",
    });
    const [url, init] = fetchFalso.mock.calls[0] ?? [];
    expect(url).toBe("/expedientes/api/resumen");
    expect(init?.method ?? "GET").toBe("GET");
    expect(init?.credentials).toBe("same-origin");
    // El número es de cada persona: nunca de la memoria del navegador.
    expect(init?.cache).toBe("no-store");
    expect(init?.headers).toEqual({ "x-peticion-de-fondo": "1" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("el resumen de ejemplo del servidor también va de fondo: no alarga la sesión", async () => {
    const fetchFalso = responder({ generadoEn: "2026-12-14T08:41:00.000Z", aplicaciones: [] });
    vi.stubGlobal("fetch", fetchFalso);
    await fetchResumen();
    expect(fetchFalso.mock.calls[0]?.[1]?.headers).toEqual({ "x-peticion-de-fondo": "1" });
  });

  it("el plazo es de 3 segundos", () => {
    expect(PLAZO_RESUMEN_REAL_MS).toBe(3000);
  });

  it("una aplicación que no responde a tiempo falla, sin esperar más", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolver, rechazar) => {
            init?.signal?.addEventListener("abort", () => rechazar(init.signal?.reason));
          }),
      ),
    );
    const inicio = Date.now();
    await expect(fetchResumenReal("/expedientes/api/resumen", 60)).rejects.toBeDefined();
    expect(Date.now() - inicio).toBeLessThan(1000);
  });

  it.each([
    ["un 500", () => responder({ error: "x" }, 500)],
    ["un 403", () => responder({ error: "No tiene acceso." }, 403)],
    ["otra forma", () => responder({ total: 3 })],
    ["un número negativo", () => responder({ pendientes: -2, urgentes: 0, detalle: "d" })],
    ["un número decimal", () => responder({ pendientes: 1.5, urgentes: 0, detalle: "d" })],
    ["algo que no es JSON", () => vi.fn(async () => new Response("<html>", { status: 200 }))],
  ])("falla con %s", async (_caso, fabricar) => {
    vi.stubGlobal("fetch", fabricar());
    await expect(fetchResumenReal("/expedientes/api/resumen")).rejects.toBeDefined();
  });
});

describe("la lectura de cada aplicación", () => {
  const datos = { pendientes: 3, urgentes: 1, detalle: "d" };
  const data = datos;
  it.each([
    [{ data: undefined, isError: false, isFetching: true }, { estado: "cargando" }],
    [{ data: undefined, isError: false, isFetching: false }, { estado: "cargando" }],
    [
      { data, isError: false, isFetching: false },
      { estado: "ok", datos },
    ],
    // Releyendo con el dato anterior a la vista: no parpadea.
    [
      { data, isError: false, isFetching: true },
      { estado: "ok", datos },
    ],
    [{ data: undefined, isError: true, isFetching: false }, { estado: "error" }],
    // Si falla la relectura, no se enseña el número viejo como si fuera de ahora.
    [{ data, isError: true, isFetching: false }, { estado: "error" }],
    // Reintentando: vuelve a «leyendo» solo esa aplicación.
    [{ data: undefined, isError: true, isFetching: true }, { estado: "cargando" }],
  ])("%j", (consulta, esperada) => {
    expect(lecturaDeConsulta(consulta)).toEqual(esperada);
  });
});

describe("los totales solo suman datos reales", () => {
  const ok = (pendientes: number, urgentes: number): Lecturas[string] => ({
    estado: "ok",
    datos: { pendientes, urgentes, detalle: "d" },
  });

  it("sin ninguna lectura correcta no hay total, ni un cero", () => {
    expect(totalesReales({})).toBeUndefined();
    expect(totalesReales({ expedientes: { estado: "cargando" } })).toBeUndefined();
    expect(totalesReales({ expedientes: { estado: "error" } })).toBeUndefined();
  });

  it("suma lo leído y dice qué queda fuera", () => {
    expect(
      totalesReales({ expedientes: ok(33, 13), otra: { estado: "error" }, mas: ok(2, 0) }),
    ).toEqual({ pendientes: 35, urgentes: 13, aplicaciones: 2, sinContar: ["otra"] });
  });

  it("un cero leído de verdad sí es un total", () => {
    expect(totalesReales({ expedientes: ok(0, 0) })).toMatchObject({
      pendientes: 0,
      urgentes: 0,
      aplicaciones: 1,
    });
  });
});

describe("el orden del inicio no mezcla ejemplos con datos reales", () => {
  const AHORA = "2026-12-23T09:42:00.000Z";
  const claves = (...c: string[]) => c.map((clave) => ({ clave }));
  const orden = (apps: string[], lecturas: Lecturas) =>
    ordenDeInicio(claves(...apps), lecturas, AHORA).map((a) => a.clave);

  it("con lo leído solo se mueven las aplicaciones leídas; las demás conservan su sitio", () => {
    const lecturas: Lecturas = {
      b: { estado: "ok", datos: { pendientes: 9, urgentes: 4, detalle: "d" } },
    };
    expect(orden(["a", "b", "c"], lecturas)).toEqual(["b", "a", "c"]);
  });

  it("sin ninguna lectura no cambia nada", () => {
    expect(orden(["a", "b"], {})).toEqual(["a", "b"]);
  });

  it("una que falla o se está leyendo no cambia de sitio: no se mueve el botón de «Reintentar»", () => {
    const lecturas: Lecturas = {
      a: { estado: "error" },
      b: { estado: "cargando" },
      c: { estado: "ok", datos: { pendientes: 1, urgentes: 0, detalle: "d" } },
    };
    expect(orden(["a", "b", "c"], lecturas)).toEqual(["c", "a", "b"]);
  });

  it("no modifica la lista que recibe", () => {
    const apps = claves("a", "b");
    ordenDeInicio(
      apps,
      { b: { estado: "ok", datos: { pendientes: 5, urgentes: 1, detalle: "d" } } },
      AHORA,
    );
    expect(apps.map((a) => a.clave)).toEqual(["a", "b"]);
  });
});
