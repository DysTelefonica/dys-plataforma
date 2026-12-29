import type { Marco as DatosMarco } from "@dys/ui/marco";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../shared/me";
import { App } from "./App";
import type { RutaCatalogo } from "./catalogo-ruta";
import { claveMarco } from "./marco";
import css from "./styles.css?raw";
import tarjeta from "./tarjeta.tsx?raw";

const TABLERO = "/desarrollo/";
const CATALOGO = "/desarrollo/catalogo";
const AYUDA = "/desarrollo/ayuda";
const VOLVER = '<a href="/">Volver a la Lanzadera</a>';

const BASE: Me = {
  id: "101",
  name: "Persona Prueba01",
  adminGeneral: false,
  permisosPorAplicacion: {},
  datosReales: false,
  aplicaciones: [],
};
const ADMIN: Me = { ...BASE, adminGeneral: true };
const TRAMITA: Me = {
  ...BASE,
  aplicaciones: [
    { clave: "alfa", nombre: "Aplicación Alfa", repositorio: "org-ejemplo/repo-alfa" },
  ],
};
const SIN_PAPEL: Me = { ...BASE, permisosPorAplicacion: { nc: { EsUsuarioTecnico: true } } };
const CATALOGOS = [
  { clave: "nc", nombre: "Una", totalFunciones: 3, respondidas: 1, terminado: false },
];
const MARCO: DatosMarco = {
  persona: { nombre: "Persona Prueba01", cargo: "Cargo de prueba" },
  aplicaciones: [
    { clave: "alfa", nombre: "Aplicación Alfa", url: "/alfa/", estado: "web" },
    { clave: "beta", nombre: "Aplicación Beta", url: null, estado: "access" },
  ],
  suplantacion: null,
};

type Datos = {
  me?: Me;
  /** `undefined`: todavía no ha llegado. */
  catalogos?: typeof CATALOGOS | [];
  /** `undefined`: todavía no ha llegado; `null`: no contesta. */
  marco?: DatosMarco | null;
  catalogo?: RutaCatalogo | null;
  ayuda?: boolean;
};

function crear({ me = BASE, catalogos, marco, catalogo = null, ayuda = false }: Datos) {
  const cliente = new QueryClient();
  cliente.setQueryData(["me"], me);
  cliente.setQueryData(["tareas"], []);
  if (catalogos !== undefined) cliente.setQueryData(["catalogos"], catalogos);
  if (marco !== undefined) cliente.setQueryData(claveMarco(me), marco);
  // React separa los textos contiguos con comentarios.
  const html = renderToString(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(App, { catalogo, ayuda }),
    ),
  ).replaceAll("<!-- -->", "");
  return { html, cliente };
}
const pintar = (datos: Datos) => crear(datos).html;

/** Las entradas del menú lateral: texto, dirección y si es la pantalla abierta. */
function secciones(html: string) {
  const menu = /<nav class="side"[^>]*>(.*?)<\/nav>/.exec(html)?.[1] ?? "";
  return [...menu.matchAll(/<a class="sl" href="([^"]*)"( aria-current="page")?>(.*?)<\/a>/g)].map(
    ([, href, actual, resto]) => ({
      texto: /<span>([^<]*)<\/span>/.exec(resto ?? "")?.[1],
      href,
      actual: actual !== undefined,
    }),
  );
}

describe("el menú lateral: solo las secciones de esta aplicación", () => {
  it.each([
    ["el administrador general", ADMIN, [], ["Tareas", "Ayuda"]],
    ["quien tramita una aplicación", TRAMITA, [], ["Tareas", "Ayuda"]],
    [
      "quien tramita y tiene catálogo",
      TRAMITA,
      CATALOGOS,
      ["Tareas", "Catálogo de funciones", "Ayuda"],
    ],
    [
      "el administrador con catálogo",
      ADMIN,
      CATALOGOS,
      ["Tareas", "Catálogo de funciones", "Ayuda"],
    ],
    ["quien solo responde el catálogo", SIN_PAPEL, CATALOGOS, ["Catálogo de funciones", "Ayuda"]],
  ] as const)("%s ve %j", (_quien, me, catalogos, esperadas) => {
    const html = pintar({ me, catalogos: [...catalogos], marco: MARCO });
    expect(secciones(html).map((s) => s.texto)).toEqual(esperadas);
    expect(html).toContain('aria-label="Menú principal de Desarrollo"');
  });

  it("las direcciones son las de siempre", () => {
    const html = pintar({ me: TRAMITA, catalogos: [...CATALOGOS], marco: MARCO });
    expect(secciones(html).map((s) => s.href)).toEqual([TABLERO, CATALOGO, AYUDA]);
  });

  it("quien no tiene papel ni catálogo solo ve la ayuda, y que no hay acceso", () => {
    const html = pintar({ me: SIN_PAPEL, catalogos: [], marco: MARCO });
    expect(secciones(html).map((s) => s.texto)).toEqual(["Ayuda"]);
    expect(html).toContain("Sin acceso a las tareas de desarrollo");
  });

  it("mientras no llega la lista de catálogos, no se enseña esa sección", () => {
    const html = pintar({ me: TRAMITA, marco: MARCO });
    expect(secciones(html).map((s) => s.texto)).toEqual(["Tareas", "Ayuda"]);
  });

  it("marca la sección que está abierta", () => {
    const tablero = pintar({ me: TRAMITA, catalogos: [...CATALOGOS], marco: MARCO });
    expect(secciones(tablero).map((s) => s.actual)).toEqual([true, false, false]);
    const catalogo = pintar({
      me: TRAMITA,
      catalogos: [...CATALOGOS],
      marco: MARCO,
      catalogo: { clave: null, resultados: false },
    });
    expect(secciones(catalogo).map((s) => s.actual)).toEqual([false, true, false]);
    const ayuda = pintar({ me: TRAMITA, catalogos: [...CATALOGOS], marco: MARCO, ayuda: true });
    expect(secciones(ayuda).map((s) => s.actual)).toEqual([false, false, true]);
  });

  it("los resultados no son una sección: siguen detrás de su botón, dentro del catálogo", () => {
    const html = pintar({
      me: ADMIN,
      catalogos: [...CATALOGOS],
      marco: MARCO,
      catalogo: { clave: "nc", resultados: true },
    });
    expect(secciones(html).map((s) => s.texto)).toEqual([
      "Tareas",
      "Catálogo de funciones",
      "Ayuda",
    ]);
    expect(secciones(html).map((s) => s.actual)).toEqual([false, true, false]);
  });
});

describe("la cabecera y el botón de aplicaciones", () => {
  it("lleva el botón de la ayuda de la pantalla, también quien no tiene papel en el tablero", () => {
    for (const me of [ADMIN, TRAMITA, SIN_PAPEL]) {
      const html = pintar({ me, catalogos: [], marco: MARCO });
      expect(/<header class="top">.*?<\/header>/.exec(html)?.[0]).toContain(
        "Ayuda de esta pantalla",
      );
    }
  });

  it("con las aplicaciones de la Lanzadera, el botón ocupa el sitio de la marca", () => {
    const html = pintar({ me: TRAMITA, catalogos: [], marco: MARCO });
    expect(html).toMatch(
      /<header class="top"><span class="top-marca"><svg class="logo-telefonica"[^>]*>.*?<\/svg><\/span><span class="top-sep" aria-hidden="true"><\/span><div class="cambio-app"><button class="cambio"/,
    );
    expect(html).toContain("Cambiar de aplicación. Está en </span>Desarrollo");
    expect(html).not.toContain("Volver a la Lanzadera");
    expect(html).not.toContain('class="brand"');
    expect(html).toContain("Persona Prueba01");
  });

  it.each([
    ["mientras no llega, sin esperarla", undefined],
    ["si la Lanzadera no contesta, falla o contesta algo inválido", null],
  ])("%s: las secciones y «Volver a la Lanzadera», sin avisos de error", (_caso, marco) => {
    const html = pintar({ me: TRAMITA, catalogos: [...CATALOGOS], marco });
    expect(html).toContain('<a class="brand" href="/desarrollo/" aria-label="Desarrollo, inicio">');
    expect(html).toContain(`<nav aria-label="Lanzadera">${VOLVER}</nav>`);
    expect(html).not.toContain('class="cambio"');
    expect(secciones(html).map((s) => s.texto)).toEqual([
      "Tareas",
      "Catálogo de funciones",
      "Ayuda",
    ]);
    // Ni en la cabecera ni en la página hay aviso de que la Lanzadera no contesta.
    expect(/<header class="top">.*?<\/header>/.exec(html)?.[0]).not.toContain("alert");
    expect(html).not.toContain("No se ha podido");
    // La página funciona igual: el tablero está en pantalla.
    expect(html).toContain("Buscar tareas");
  });

  it("no hay botón de cerrar sesión ni de cambiar contraseña: son de la Lanzadera", () => {
    const html = pintar({ me: ADMIN, catalogos: [], marco: MARCO });
    expect(html).not.toMatch(/Cerrar sesión|Cambiar contraseña/);
  });
});

describe("el marco se pide a la Lanzadera, una vez por persona vista", () => {
  afterEach(() => vi.unstubAllGlobals());
  const opciones = (me: Me) =>
    crear({ me })
      .cliente.getQueryCache()
      .find({ queryKey: claveMarco(me) })?.options as
      | { queryFn: () => Promise<unknown>; [clave: string]: unknown }
      | undefined;

  it("sin reintentos, sin guardar la respuesta anterior", () => {
    const consulta = opciones(TRAMITA);
    expect(consulta?.staleTime).toBe(Number.POSITIVE_INFINITY);
    expect(consulta?.gcTime).toBe(0);
    expect(consulta?.retry).toBe(false);
  });

  it("al empezar o terminar una suplantación se vuelve a pedir", () => {
    const vista: Me = { ...TRAMITA, impersonation: { actor: "Persona Prueba09", mode: "ver" } };
    expect(claveMarco(vista)).not.toEqual(claveMarco(TRAMITA));
  });

  it("va a /api/marco, en la raíz del dominio, y todo fallo es «no contesta»", async () => {
    const pedir = vi.fn();
    vi.stubGlobal("fetch", pedir);
    const { queryFn } = opciones(TRAMITA) ?? {};
    pedir.mockResolvedValueOnce({ ok: true, json: async () => MARCO });
    expect(await queryFn?.()).toEqual(MARCO);
    expect(pedir.mock.calls[0]?.[0]).toBe("/api/marco");
    pedir.mockResolvedValueOnce({ ok: true, json: async () => ({ cualquier: "cosa" }) });
    expect(await queryFn?.()).toBeNull();
    pedir.mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({}) });
    expect(await queryFn?.()).toBeNull();
    pedir.mockRejectedValueOnce(new Error("sin red"));
    expect(await queryFn?.()).toBeNull();
  });
});

describe("durante una suplantación", () => {
  const vista = (mode: "ver" | "actuar"): Me => ({
    ...TRAMITA,
    name: "Persona Prueba02",
    impersonation: { actor: "Persona Prueba09", mode },
  });
  const marcoVisto: DatosMarco = {
    persona: { nombre: "Persona Prueba02", cargo: "Cargo de prueba" },
    aplicaciones: [{ clave: "gamma", nombre: "Aplicación Gamma", url: "/gamma/", estado: "web" }],
    suplantacion: {
      modo: "ver",
      nombre: "Persona Prueba02",
      finPrevisto: "2099-01-01T00:00:00.000Z",
    },
  };

  it.each([
    ["ver", "Estás viendo como <b>Persona Prueba02</b>", "Salir o actuar desde la Lanzadera"],
    ["actuar", "Actuando como <b>Persona Prueba02</b>", "Salir desde la Lanzadera"],
  ] as const)(
    "en «%s» la franja común dice a quién se ve y lleva a la Lanzadera",
    (modo, texto, salir) => {
      const html = pintar({ me: vista(modo), catalogos: [], marco: marcoVisto });
      expect(html).toContain(modo === "ver" ? 'class="vbar"' : 'class="vbar actuar"');
      expect(html).toContain(texto);
      expect(html).toContain(`<a class="vexit" href="/">${salir}</a>`);
      // Quién ha entrado de verdad sigue a la vista.
      expect(html).toContain("Persona Prueba09 está");
    },
  );

  it("la cabecera y el menú son los de la persona vista, con lo que contesta el servidor", () => {
    const html = pintar({ me: vista("ver"), catalogos: [], marco: marcoVisto });
    expect(html).toContain('class="cambio"');
    expect(html).toContain("Persona Prueba02");
    expect(secciones(html).map((s) => s.texto)).toEqual(["Tareas", "Ayuda"]);
    // Sin saber a quién se ve, no hay aplicaciones que enseñar, pero sí «Volver a la Lanzadera».
    expect(pintar({ me: vista("ver"), catalogos: [], marco: null })).toContain(VOLVER);
  });

  it.each([
    ["ver", "No se puede crear tareas, comentar, mover ni enviar fichas."],
    ["actuar", "Cada cambio pedirá confirmación y se hará en su nombre."],
  ] as const)("en «%s» sigue la explicación propia del tablero", (modo, regla) => {
    expect(pintar({ me: vista(modo), catalogos: [] })).toContain(regla);
  });

  it.each([
    ["ver", "No se puede responder el catálogo."],
    ["actuar", "queda registrada con el nombre de ambas personas"],
  ] as const)("en «%s» sigue la explicación propia del catálogo", (modo, regla) => {
    const html = pintar({
      me: vista(modo),
      catalogos: [...CATALOGOS],
      catalogo: { clave: null, resultados: false },
    });
    expect(html).toContain(regla);
  });

  it("no hay franja sin suplantación", () => {
    expect(pintar({ me: TRAMITA, catalogos: [], marco: MARCO })).not.toContain("vbar");
  });
});

describe("lo que no se pierde", () => {
  it("quién ha entrado y la vuelta a la Lanzadera, también sin sesión", () => {
    const cliente = new QueryClient();
    const html = renderToString(
      createElement(QueryClientProvider, { client: cliente }, createElement(App)),
    );
    expect(html).toContain('<a class="lk" href="/">Volver a la Lanzadera</a>');
    expect(html).not.toContain("<header");
  });

  it("la nota de la suplantación conserva su texto y su identificador", () => {
    const me: Me = { ...TRAMITA, impersonation: { actor: "Persona Prueba09", mode: "ver" } };
    const html = pintar({ me, catalogos: [], marco: MARCO });
    expect(html).toContain('id="aviso-suplantacion"');
    expect(html).toContain("Suplantación de solo lectura.");
    expect(html).toContain("Persona Prueba09 está viendo la pantalla como Persona Prueba01.");
  });
});

describe("la cabecera no tapa nada", () => {
  const regla = (selector: string) =>
    new RegExp(`(?:^|\\n)${selector.replaceAll(".", "\\.")} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";

  it("se queda arriba, debajo de la franja", () => {
    expect(regla(".top")).toMatch(/position:\s*sticky/);
    expect(regla(".top")).toContain("var(--bh");
  });

  it("el panel lateral y el que se queda arriba descuentan la cabecera y la franja", () => {
    for (const selector of ["dialog.drawer", ".ct-aside"]) {
      expect(regla(selector), selector).toContain("var(--tope)");
      expect(regla(selector), selector).not.toMatch(/(?<!-\s)100vh(?!\s*-\s*var)/);
    }
  });

  it("la tarjeta del tablero no usa la clase de la cabecera", () => {
    expect(css).not.toMatch(/\.kc \.top\b/);
    expect(tarjeta).not.toContain('className="top"');
  });
});
