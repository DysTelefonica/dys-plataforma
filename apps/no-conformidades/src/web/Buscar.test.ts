import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/me";
import type { OpcionesNc, PaginaNc } from "../shared/nc-proyecto";
import { App } from "./App";
import { ErrorApi } from "./api";

const TECNICO: Me = { nombre: "Persona Prueba01", rol: "tecnico", tablero: false };
const CALIDAD: Me = { nombre: "Persona Prueba03", rol: "calidad", tablero: true };
const OPCIONES: OpcionesNc = {
  codigos: ["NC0007"],
  expedientes: [{ id: 1, nombre: "PRUEBA UNO (EXP-PRUEBA-01)", titulo: "Expediente de prueba 1" }],
  juridicas: ["Jurídica Prueba A"],
  tipos: [{ id: 1, nombre: "Tipo de prueba 1" }],
  calidad: [{ id: 3, nombre: "Persona Prueba03" }],
  jefes: [{ id: 1, nombre: "Persona Prueba01" }],
  inicial: { estado: "Abiertas" },
};
const FILA: PaginaNc["items"][number] = {
  id: 7,
  codigo: "NC0007",
  descripcion: "Descripción de prueba",
  expediente: "PRUEBA UNO (EXP-PRUEBA-01)",
  estado: "ENEJECUCIONFUERADEPLAZO",
  apertura: "2026-02-01",
  cierre: null,
  vinculadaCon: "NC0004",
};
const PAGINA: PaginaNc = {
  total: 1,
  page: 1,
  size: 50,
  paginas: 1,
  enOtrosEstados: null,
  items: [FILA],
};

type Datos = { me?: Me; opciones?: OpcionesNc; lista?: [string, PaginaNc]; error?: Error };

/** La aplicación en esa dirección, con lo que ya ha contestado la API. */
function pintar(direccion: string, { me = CALIDAD, opciones, lista, error }: Datos): string {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false, retryOnMount: false } },
  });
  cliente.setQueryData(["me"], me);
  if (opciones) cliente.setQueryData(["opciones-nc"], opciones);
  if (lista) cliente.setQueryData(["nc-proyecto", lista[0]], lista[1]);
  if (error) {
    cliente
      .getQueryCache()
      .build(cliente, { queryKey: ["opciones-nc"] })
      .setState({ status: "error", error });
  }
  return renderToString(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(MemoryRouter, { initialEntries: [direccion] }, createElement(App)),
    ),
  ).replaceAll("<!-- -->", "");
}
const contenido = (html: string) => /<main.*<\/main>/s.exec(html)?.[0] ?? "";
const cuenta = (html: string) =>
  (/<p[^>]*class="cuenta".*?<\/p>/.exec(html)?.[0] ?? "").replace(/<[^>]*>/g, "");

describe("buscar no conformidad", () => {
  it("empieza con los filtros iniciales, a la vista y con su botón para quitarlos", () => {
    const html = pintar("/proyecto", { opciones: OPCIONES, lista: ["estado=Abiertas", PAGINA] });
    expect(html).toContain("No conformidades de proyecto</h1>");
    expect(html).toContain('aria-label="Quitar el filtro Estado: Abiertas"');
    expect(cuenta(html)).toBe("1 no conformidad");
    expect(html).toMatch(/<a [^>]*aria-current="page"[^>]*>.*?Buscar no conformidad/);
  });

  it("a un técnico le dice que son las suyas y cómo ver las de todos", () => {
    const html = pintar("/proyecto", {
      me: TECNICO,
      opciones: { ...OPCIONES, inicial: { estado: "Abiertas", jefe: 1 } },
      lista: ["estado=Abiertas&jefe=1", { ...PAGINA, total: 5, enOtrosEstados: 8 }],
    });
    expect(cuenta(html)).toBe(
      "5 no conformidades en las que usted es jefe de proyecto Ver las de todos Hay 8 más en otros estados. Buscar en todos",
    );
    expect(html).toContain('href="/proyecto?estado=Abiertas"');
    expect(html).toContain('href="/proyecto?jefe=1"');
    expect(html).toContain("Quitar el filtro Jefe de proyecto: Persona Prueba01");
  });

  it("la tabla: enlace a cada NC, título del estado, fechas y original de una vinculada", () => {
    const html = contenido(
      pintar("/proyecto?estado=todos&sort=codigo&dir=asc", {
        opciones: OPCIONES,
        lista: ["sort=codigo&dir=asc", PAGINA],
      }),
    );
    expect(html).toContain('href="/proyecto/7"');
    expect(html).toContain("En ejecución fuera de plazo</span>");
    expect(html).toContain("01/02/2026");
    expect(html).toContain("Vinculada con NC0004");
    expect(html.match(/aria-sort="[a-z]+"/g)).toEqual([
      'aria-sort="ascending"',
      ...Array(5).fill('aria-sort="none"'),
    ]);
    expect(html).toContain("1 a 1 de 1");
    // D-15.
    expect(html).not.toMatch(/detectad/i);
  });

  it("los dos ficheros se pueden pedir siempre, y un técnico no tiene «Nueva»", () => {
    const acciones = (me: Me) =>
      [
        ...contenido(pintar("/proyecto", { me })).matchAll(
          /<button[^>]*class="btn"[^>]*>(.*?)<\/button>/g,
        ),
      ].map(([, dentro = ""]) => dentro.replace(/<[^>]*>/g, ""));
    for (const me of [TECNICO, CALIDAD]) {
      expect(acciones(me)).toEqual(expect.arrayContaining(["Exportar a Excel", "Informe Word"]));
      const nueva = contenido(pintar("/proyecto", { me })).includes('href="/nueva"');
      expect(nueva).toBe(me === CALIDAD);
    }
  });

  it("sin resultados, lo dice y ofrece quitar los filtros", () => {
    const html = pintar("/proyecto?q=nada", {
      opciones: OPCIONES,
      lista: ["q=nada", { ...PAGINA, total: 0, paginas: 0, items: [] }],
    });
    expect(cuenta(html)).toBe("0 no conformidades");
    expect(html).toContain("Ninguna no conformidad cumple esos filtros");
    expect(html).toContain("Quitar todos los filtros</button>");
    expect(html).not.toContain("<table");
  });

  it("mientras no llegan los datos, lo dice", () => {
    expect(cuenta(pintar("/proyecto", {}))).toBe("Cargando…");
  });

  it("si la dirección no es válida, lo dice y usa los filtros iniciales", () => {
    const html = pintar("/proyecto?estado=OTRO", {
      opciones: OPCIONES,
      lista: ["estado=Abiertas", PAGINA],
    });
    expect(html).toContain("La dirección no es válida");
    expect(html).toContain("Quitar el filtro Estado: Abiertas");
  });

  it.each([
    [
      "sin base de datos",
      new ErrorApi(503, undefined, "La búsqueda no está disponible: no hay base de datos."),
      "La búsqueda no está disponible: no hay base de datos.",
    ],
    ["si falla", new ErrorApi(500), "No se han podido cargar las no conformidades."],
    [
      "sin conexión",
      new TypeError("Failed to fetch"),
      "No se han podido cargar las no conformidades.",
    ],
  ])("%s, lo dice y deja reintentar", (_caso, error, texto) => {
    const html = contenido(pintar("/proyecto", { error }));
    expect(html).toContain('role="alert"');
    expect(html).toContain(texto);
    expect(html).toContain("Reintentar</button>");
    expect(html).not.toMatch(/sesión|Cargando/);
  });

  it("si la sesión ha caducado, avisa como el resto de la aplicación", () => {
    const html = contenido(pintar("/proyecto", { error: new ErrorApi(401) }));
    expect(html).toContain("Su sesión ha caducado.");
    expect(html).not.toContain("No se han podido cargar");
  });
});

it("mientras llega la ficha, lo dice y deja volver a los resultados", () => {
  const html = pintar("/proyecto/7", {});
  expect(html).toContain("No conformidad de proyecto</h1>");
  expect(contenido(html)).toContain("Cargando…");
  expect(html).toMatch(/<a href="\/proyecto"[^>]*>Volver a los resultados<\/a>/);
});
