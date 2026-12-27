import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../shared/me";
import type { TipoNc } from "../shared/tipos-proyecto";
import { App } from "./App";
import { ErrorApi } from "./api";
import { cambiarTipo, crearTipo, eliminarTipo, fetchTipos } from "./api-tipos";
import { conflictoDe } from "./edicion-ficha";
import { PantallaEditable } from "./FichaEditable";
import { efectoDelCambio, enCuantas, leerNombre, noEliminado, yaNoEsta } from "./reglas-tipos";
import { EliminarTipo, NombreTipo } from "./Tipos";

const CALIDAD: Me = { nombre: "Persona Prueba03", rol: "calidad", tablero: true };
const TECNICO: Me = { nombre: "Persona Prueba01", rol: "tecnico", tablero: false };
const VIENDO: Me = { ...CALIDAD, suplantacion: { actor: "Persona Prueba05", modo: "ver" } };
const SIN_USAR: TipoNc = { id: 2, nombre: "Embalaje", usos: 0 };
const TIPOS: TipoNc[] = [
  { id: 1, nombre: "Documentación", usos: 14 },
  SIN_USAR,
  { id: 3, nombre: "Instalación", usos: 1 },
];
const CAMBIADO = new ErrorApi(
  409,
  "cambiada",
  "No se ha grabado: Persona Prueba04 ha cambiado este tipo.",
  undefined,
  { cuando: "2026-12-27T10:42:09", nombre: "Embalaje y transporte" },
);

const leido = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function pintar(
  elemento: ReactElement,
  { me = CALIDAD, tipos, error }: { me?: Me; tipos?: TipoNc[]; error?: Error } = {},
): string {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false, retryOnMount: false } },
  });
  cliente.setQueryData(["me"], me);
  if (tipos) cliente.setQueryData(["tipos"], tipos);
  if (error) {
    cliente
      .getQueryCache()
      .build(cliente, { queryKey: ["tipos"] })
      .setState({ status: "error", error });
  }
  const router = createMemoryRouter([{ path: "*", element: elemento }], {
    initialEntries: ["/tipos"],
  });
  return renderToString(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(RouterProvider, { router }),
    ),
  ).replaceAll("<!-- -->", "");
}
const pagina = (datos: Parameters<typeof pintar>[1]) =>
  /<main.*<\/main>/s.exec(pintar(createElement(App), datos))?.[0] ?? "";

describe("las reglas de los tipos", () => {
  it("dice en cuántas se usa y qué pasa con ellas al cambiar el nombre", () => {
    expect([0, 1, 14].map(enCuantas)).toEqual([
      "Ninguna",
      "1 no conformidad",
      "14 no conformidades",
    ]);
    expect([0, 1, 14].map(efectoDelCambio)).toEqual([
      undefined,
      "La no conformidad que lo usa pasará a tener el nombre nuevo.",
      "Las 14 no conformidades que lo usan pasarán a tener el nombre nuevo.",
    ]);
  });

  it("el nombre hace falta, cabe y, al cambiarlo, es otro", () => {
    expect(leerNombre("  Entrega ")).toEqual({ nombre: "Entrega" });
    expect(leerNombre("  ")).toEqual({ error: "Escriba el tipo" });
    expect(leerNombre("x".repeat(255)).error).toBeUndefined();
    expect(leerNombre("x".repeat(256))).toEqual({ error: "No puede pasar de 255 caracteres" });
    expect(leerNombre("Embalaje ", "Embalaje")).toEqual({ error: "No hay cambios que guardar" });
    // Solo las mayúsculas sí es un cambio.
    expect(leerNombre("EMBALAJE", "Embalaje")).toEqual({ nombre: "EMBALAJE" });
  });

  it("si otra persona lo ha cambiado, el conflicto trae el nombre de ahora", () => {
    expect(conflictoDe(CAMBIADO, "2026-12-27")).toEqual({
      frase: "No se ha grabado: Persona Prueba04 ha cambiado este tipo a las 10:42.",
      ahora: { nombre: "Embalaje y transporte" },
    });
  });

  it("si no se elimina, dice que no y por qué", () => {
    expect(noEliminado(CAMBIADO, "2026-12-27")).toEqual({
      tono: "amb",
      hecho: "No se ha eliminado: Persona Prueba04 ha cambiado este tipo a las 10:42.",
      ademas:
        "Ahora se llama «Embalaje y transporte». Si todavía quiere eliminarlo, pulse otra vez «Eliminar».",
    });
    const enUso = "Lo usa 1 no conformidad. No se puede eliminar.";
    expect(noEliminado(new ErrorApi(409, undefined, enUso))).toEqual({
      tono: "amb",
      hecho: "No se ha eliminado.",
      ademas: enUso,
    });
    expect(noEliminado(new ErrorApi(404, undefined, "No existe o ya no está."))).toEqual({
      tono: "amb",
      hecho: "Este tipo ya no está.",
      ademas: "Lo ha eliminado otra persona.",
    });
    expect(noEliminado(new TypeError("Failed to fetch"))).toEqual({
      tono: "red",
      hecho: "No se ha podido eliminar. Vuelva a intentarlo.",
    });
  });

  it("si se elimina mientras se cambia, lo escrito sigue a la vista", () => {
    expect(yaNoEsta("Cajas")).toEqual({
      tono: "amb",
      hecho: "No se ha grabado: este tipo ya no está.",
      ademas:
        "Lo ha eliminado otra persona. Había escrito «Cajas»: si hace falta, añádalo de nuevo.",
    });
  });
});

describe("la pantalla de los tipos", () => {
  it("cada uno con cuántas lo usan y sus dos botones", () => {
    const html = pagina({ tipos: TIPOS });
    expect(leido(html)).toContain("3 tipos");
    expect(leido(html)).toContain("contando también las borradas");
    const filas = [...html.matchAll(/<tr>(.*?)<\/tr>/g)].slice(1).map(([, f = ""]) => leido(f));
    expect(filas).toEqual([
      "Documentación 14 no conformidades Cambiar nombre Eliminar",
      "Embalaje Ninguna Cambiar nombre Eliminar",
      "Instalación 1 no conformidad Cambiar nombre Eliminar",
    ]);
    expect(html).toContain('aria-label="Eliminar Embalaje"');
    expect(html).toContain("Añadir tipo</button>");
    expect(leido(pagina({ tipos: [SIN_USAR] }))).toContain("1 tipo ");
  });

  it("uno guardado sin nombre se puede reconocer y nombrar", () => {
    const html = pagina({ tipos: [{ id: 4, nombre: "", usos: 0 }] });
    expect(html).toContain("<b>Sin nombre</b>");
    expect(html).toContain('aria-label="Cambiar nombre de Sin nombre"');
    expect(leerNombre("Entrega", "")).toEqual({ nombre: "Entrega" });
  });

  it("sin ninguno, se puede añadir el primero", () => {
    const html = pagina({ tipos: [] });
    expect(leido(html)).toContain("Todavía no hay ningún tipo Añada el primero");
    expect(html).toContain("Añadir tipo</button>");
    expect(html).not.toContain("<table");
  });

  it("mientras carga, si falla y si la sesión ha caducado, lo dice y no deja añadir", () => {
    const casos = [
      [pagina({}), "Cargando…"],
      [pagina({ error: new ErrorApi(500) }), "No se han podido cargar los tipos. Reintentar"],
      [pagina({ error: new ErrorApi(401) }), "Su sesión ha caducado. Volver a entrar"],
    ] as const;
    for (const [html, texto] of casos) {
      expect(leido(html)).toContain(texto);
      expect(html).not.toContain("Añadir tipo");
    }
  });

  it("un técnico no los ve", () => {
    const html = pagina({ me: TECNICO, tipos: TIPOS });
    expect(leido(html)).toBe(
      "Tipos de no conformidad Los tipos solo los ven y los cambian Calidad y los administradores.",
    );
  });

  const ventanas = { cerrar: () => {}, avisar: () => {}, alResponder: () => {} };
  const conVentana = (ventana: ReactElement, me: Me) =>
    pintar(createElement(PantallaEditable, { me }, ventana), { me });

  it("uno en uso no se puede eliminar y dice por qué", () => {
    const [enUso] = TIPOS as [TipoNc];
    const html = conVentana(
      createElement(EliminarTipo, { me: CALIDAD, tipo: enUso, ...ventanas }),
      CALIDAD,
    );
    expect(leido(html)).toBe(
      "No se puede eliminar «Documentación» Lo usan 14 no conformidades, contando también las borradas. Cerrar",
    );
  });

  it("viendo como otra persona se abre, pero no se graba ni se elimina", () => {
    const comunes = { me: VIENDO, tipo: SIN_USAR, ...ventanas };
    for (const [ventana, boton] of [
      [createElement(NombreTipo, comunes), "Grabar"],
      [createElement(EliminarTipo, comunes), "Eliminar"],
    ] as const) {
      const html = conVentana(ventana, VIENDO);
      expect(html).toMatch(new RegExp(`aria-disabled="true"[^>]*>${boton}</button>`));
      expect(html).toContain("en solo lectura: no puede grabar.");
    }
  });
});

describe("la API de los tipos", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("cada escritura lleva lo suyo y, actuando, va confirmada", async () => {
    const enviadas: unknown[] = [];
    vi.stubGlobal("fetch", async (url: string, { method, headers, body }: RequestInit = {}) => {
      const confirmada = new Headers(headers).get("X-Confirmar-Actuar");
      enviadas.push([
        method,
        url.replace(/^.*\/api/, "/api"),
        JSON.parse(String(body)),
        confirmada,
      ]);
      return Response.json(SIN_USAR);
    });
    const actuando: Me = {
      ...CALIDAD,
      suplantacion: { actor: "Persona Prueba05", modo: "actuar" },
    };
    await crearTipo(CALIDAD, "Embalaje");
    await cambiarTipo(actuando, 2, { base: "Embalaje", nombre: "Cajas" });
    await eliminarTipo(actuando, SIN_USAR);
    expect(enviadas).toEqual([
      ["POST", "/api/tipos", { nombre: "Embalaje" }, null],
      ["PUT", "/api/tipos/2", { base: "Embalaje", nombre: "Cajas" }, "1"],
      ["DELETE", "/api/tipos/2", { base: "Embalaje" }, "1"],
    ]);
  });

  it("lee la lista", async () => {
    vi.stubGlobal("fetch", async () => Response.json(TIPOS));
    expect(await fetchTipos()).toEqual(TIPOS);
  });
});
