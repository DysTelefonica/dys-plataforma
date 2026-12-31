import type { Marco } from "@dys/ui/marco";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../shared/me";
import { App } from "./App";
import codigoApp from "./App.tsx?raw";
import { ErrorApi, fetchMe, fetchNcProyecto, urlApi } from "./api";
import { claveMarco } from "./Cabecera";

const ME: Me = { nombre: "Persona Prueba01", rol: "tecnico", tablero: false };

/** La página con lo último que se supo de la persona y, si lo hubo, el fallo al preguntarlo. */
function pintar(me: Me | undefined, error?: Error, marco?: Marco | null, ruta = "/"): string {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false, retryOnMount: false } },
  });
  if (me) cliente.setQueryData(["me"], me);
  if (me && marco !== undefined) cliente.setQueryData(claveMarco(me), marco);
  if (error) {
    cliente
      .getQueryCache()
      .build(cliente, { queryKey: ["me"] })
      .setState({ status: "error", error });
  }
  // React separa los textos contiguos con comentarios.
  return renderToString(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(MemoryRouter, { initialEntries: [ruta] }, createElement(App)),
    ),
  ).replaceAll("<!-- -->", "");
}

const MENU = 'aria-label="Menú principal de No Conformidades"';
const LANZADERA = 'href="/">Volver a la Lanzadera</a>';

describe("página de inicio", () => {
  it("mientras no se sabe quién entra, lo dice", () => {
    const html = pintar(undefined);
    expect(html).toContain("Cargando…");
    expect(html).not.toContain(MENU);
  });

  it("dice quién ha entrado y enseña el menú", () => {
    const html = pintar(ME);
    expect(html).toContain(MENU);
    expect(html).toContain("<h1>Inicio</h1>");
    expect(html).toContain("<b>Persona Prueba01</b>");
    expect(html).toContain("Buscar no conformidad");
    // A un técnico no se le enseñan las auditorías ni lo que no puede usar.
    expect(html).not.toMatch(/Auditorías<\/h2>|class="tarjeta"[^>]*aria-disabled/);
    expect(pintar({ ...ME, rol: "calidad" })).toContain("Auditorías</h2>");
    expect(html).toContain(LANZADERA);
    expect(html).not.toContain('role="alert"');
  });

  it("viendo como otra persona, avisa de quién es, de quién mira y de que es solo lectura", () => {
    const html = pintar({ ...ME, suplantacion: { actor: "Persona Prueba09", modo: "ver" } });
    const aviso = /<div class="vtop".*?<\/div>/.exec(html)?.[0] ?? "";
    expect(aviso.replace(/<[^>]*>/g, "").replace(/\s+/g, " ")).toBe(
      "Estás viendo como Persona Prueba01 · Solo lectura Salir desde la LanzaderaQuien mira es Persona Prueba09",
    );
    expect(aviso).toContain('href="/"');
    expect(html).toContain(MENU);
    expect(pintar(ME)).not.toContain("vbar");
  });

  it("actuando como otra persona, avisa de a nombre de quién y cómo se registra cada cambio", () => {
    const html = pintar({ ...ME, suplantacion: { actor: "Persona Prueba09", modo: "actuar" } });
    const aviso = /<div class="vtop".*?<\/div>/.exec(html)?.[0] ?? "";
    expect(aviso.replace(/<[^>]*>/g, "").replace(/\s+/g, " ")).toBe(
      "Actuando como Persona Prueba01 · cada acción queda firmada con tu usuario Salir desde la LanzaderaCada cambio se registra como «hecho por Persona Prueba09 actuando como Persona Prueba01»",
    );
    expect(aviso).toContain('href="/"');
    expect(html).toContain(MENU);
  });

  it("sin sesión, lo dice y lleva a la Lanzadera", () => {
    const html = pintar(undefined, new ErrorApi(401));
    expect(html).toContain("No ha iniciado sesión.");
    expect(html).toContain(LANZADERA);
    expect(html).not.toContain("caducado");
    expect(html).not.toContain(MENU);
  });

  it("si la sesión caduca con la página abierta, avisa y ofrece volver a entrar", () => {
    const html = pintar(ME, new ErrorApi(401));
    expect(html).toContain("Su sesión ha caducado.");
    expect(html).toContain(`href="${import.meta.env.BASE_URL}">Volver a entrar</a>`);
    expect(html).toContain("Persona Prueba01");
    expect(html).toContain(MENU);
  });

  it.each([
    ["al entrar", undefined],
    ["con la página abierta", ME],
  ])("sin permiso %s, lo dice y no enseña la aplicación", (_caso, me) => {
    const html = pintar(me, new ErrorApi(403));
    expect(html).toContain("No tiene acceso a No Conformidades.");
    expect(html).toContain(LANZADERA);
    expect(html).not.toContain("Persona Prueba01");
    expect(html).not.toContain(MENU);
  });

  it.each([
    ["al entrar", undefined],
    ["con la página abierta", ME],
  ])(
    "suplantando %s, dice que hay que salir de ese modo y no enseña la aplicación",
    (_caso, me) => {
      const html = pintar(me, new ErrorApi(403, "suplantacion"));
      expect(html).toContain(
        "<b>No se puede entrar en No Conformidades con este modo de ver o actuar como otra persona.</b> Salga antes de ese modo en la Lanzadera.",
      );
      expect(html).toContain(LANZADERA);
      expect(html).not.toMatch(/No tiene acceso|sesión|Persona Prueba01/);
      expect(html).not.toContain(MENU);
    },
  );

  it.each([
    ["el servidor falla", new ErrorApi(503)],
    ["no hay conexión", new TypeError("Failed to fetch")],
  ])("si %s, no lo confunde con la sesión y deja reintentar", (_caso, error) => {
    const html = pintar(undefined, error);
    expect(html).toContain("No se ha podido conectar con el servidor.");
    expect(html).toContain("Reintentar</button>");
    expect(html).not.toMatch(/sesión|acceso/);
    expect(html).not.toContain(MENU);
  });
});

describe("el aviso de entorno de pruebas", () => {
  const AVISO =
    '</header><p class="aviso-pruebas" role="note" aria-label="Entorno de pruebas"><b>Entorno de pruebas:</b> los datos no son reales.</p>';
  const suplantacion = { actor: "Persona Prueba09", modo: "actuar" as const };

  it.each(["administrador", "calidad", "tecnico"] as const)(
    "a %s se le enseña bajo la cabecera en todas las páginas, también actuando como otra persona",
    (rol) => {
      const rutas = [...codigoApp.matchAll(/path="([^"]+)"/g)].map(([, ruta = ""]) =>
        ruta.replace(":id", "4").replace("*", "/"),
      );
      expect(rutas).toContain("/ayuda");
      for (const ruta of rutas) {
        for (const me of [
          { ...ME, rol },
          { ...ME, rol, suplantacion },
        ]) {
          const html = pintar({ ...me, entornoPruebas: true }, undefined, null, ruta);
          expect(html.includes(AVISO), ruta).toBe(true);
        }
      }
    },
  );

  it("fuera de un entorno de pruebas no sale", () => {
    expect(pintar(ME)).not.toMatch(/aviso-pruebas|Entorno de pruebas/);
  });
});

describe("el botón de aplicaciones", () => {
  const MARCO: Marco = {
    persona: { nombre: "Persona Prueba01", cargo: "Cargo de prueba" },
    aplicaciones: [{ clave: "nc", nombre: "No Conformidades", url: "/nc/", estado: "web" }],
    suplantacion: null,
  };

  it("con lo que cuenta la Lanzadera, ocupa el sitio de la marca", () => {
    const html = pintar(ME, undefined, MARCO);
    expect(html).toContain("Cambiar de aplicación. Está en </span>No Conformidades");
    expect(html).not.toMatch(/class="brand"|Volver a la Lanzadera/);
    expect(html).toContain(MENU);
  });

  it.each([undefined, null])("sin ello (%s), la cabecera es la de siempre", (marco) => {
    const html = pintar(ME, undefined, marco);
    expect(html).toContain('aria-label="No Conformidades, inicio"');
    expect(html).toContain(LANZADERA);
    expect(html).not.toContain('class="cambio"');
  });

  it("viendo como otra persona se pregunta de nuevo, y sigue el aviso", () => {
    const suplantacion = { actor: "Persona Prueba09", modo: "ver" as const };
    const vista: Me = { ...ME, suplantacion };
    const actuando: Me = { ...ME, suplantacion: { ...suplantacion, modo: "actuar" } };
    expect(claveMarco(vista)).not.toEqual(claveMarco(ME));
    expect(claveMarco(actuando)).not.toEqual(claveMarco(vista));
    const html = pintar(vista, undefined, MARCO);
    expect(html).toContain('class="cambio"');
    expect(html).toContain("Salir desde la Lanzadera");
  });
});

describe("API", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("cuelga de la base de la web", () => {
    expect(urlApi("/api/me", "/nc/")).toBe("/nc/api/me");
    expect(urlApi("/api/me", "/")).toBe("/api/me");
  });

  it("devuelve la persona, y un rechazo es un ErrorApi con su estado", async () => {
    vi.stubGlobal("fetch", async () => Response.json(ME));
    expect(await fetchMe()).toEqual(ME);
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 403 }));
    await expect(fetchMe()).rejects.toMatchObject({ estado: 403, codigo: undefined });
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: "No", codigo: "suplantacion" }, { status: 403 }),
    );
    await expect(fetchMe()).rejects.toMatchObject({ estado: 403, codigo: "suplantacion" });
  });

  it("un fallo de la búsqueda trae lo que ha dicho el servidor", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "Sin base." }, { status: 503 }));
    await expect(fetchNcProyecto(new URLSearchParams())).rejects.toMatchObject({
      estado: 503,
      texto: "Sin base.",
    });
  });
});
