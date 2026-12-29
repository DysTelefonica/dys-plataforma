import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Cabecera } from "../Cabecera";
import { OPCIONES_TEMA, PanelTema, SelectorTema, siguienteIndiceTema } from "../SelectorTema";
import {
  aplicarTema,
  CLAVE_TEMA,
  guardarPreferenciaTema,
  iniciarTema,
  leerPreferenciaTema,
  type PreferenciaTema,
  resolverTema,
  SCRIPT_TEMA_INICIAL,
} from "../tema";

function crearAlmacen(inicial: Record<string, string> = {}) {
  const mapa = new Map<string, string>(Object.entries(inicial));
  return {
    getItem: (clave: string) => mapa.get(clave) ?? null,
    setItem: (clave: string, valor: string) => {
      mapa.set(clave, valor);
    },
  };
}

function crearRaizFalsa() {
  const attrs = new Map<string, string>();
  return {
    attrs,
    setAttribute: (nombre: string, valor: string) => {
      attrs.set(nombre, valor);
    },
    removeAttribute: (nombre: string) => {
      attrs.delete(nombre);
    },
    getAttribute: (nombre: string) => attrs.get(nombre) ?? null,
  };
}

function crearMediaFalsa(oscuroInicial: boolean) {
  let matches = oscuroInicial;
  const oyentes = new Set<(ev: MediaQueryListEvent) => void>();
  return {
    get matches() {
      return matches;
    },
    addEventListener: (_tipo: string, fn: (ev: MediaQueryListEvent) => void) => {
      oyentes.add(fn);
    },
    removeEventListener: (_tipo: string, fn: (ev: MediaQueryListEvent) => void) => {
      oyentes.delete(fn);
    },
    emitir(oscuro: boolean) {
      matches = oscuro;
      for (const fn of oyentes) {
        fn({ matches: oscuro } as MediaQueryListEvent);
      }
    },
    oyentesCount: () => oyentes.size,
  };
}

describe("tema — persistencia y resolución", () => {
  it("lee 'sistema' por defecto o ante valores desconocidos y guarda preferencias válidas", () => {
    const almacen = crearAlmacen();
    expect(leerPreferenciaTema(almacen)).toBe("sistema");

    guardarPreferenciaTema("oscuro", almacen);
    expect(almacen.getItem(CLAVE_TEMA)).toBe("oscuro");
    expect(leerPreferenciaTema(almacen)).toBe("oscuro");

    guardarPreferenciaTema("claro", almacen);
    expect(leerPreferenciaTema(almacen)).toBe("claro");

    const invalido = crearAlmacen({ [CLAVE_TEMA]: "azul-raro" });
    expect(leerPreferenciaTema(invalido)).toBe("sistema");
  });

  it("tolera errores de almacenamiento sin lanzar excepciones", () => {
    const roto = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(leerPreferenciaTema(roto)).toBe("sistema");
    expect(() => guardarPreferenciaTema("oscuro", roto)).not.toThrow();
  });

  it("resuelve correctamente 'claro', 'oscuro' y 'sistema'", () => {
    expect(resolverTema("claro", true)).toBe("claro");
    expect(resolverTema("claro", false)).toBe("claro");
    expect(resolverTema("oscuro", false)).toBe("oscuro");
    expect(resolverTema("oscuro", true)).toBe("oscuro");
    expect(resolverTema("sistema", true)).toBe("oscuro");
    expect(resolverTema("sistema", false)).toBe("claro");
  });

  it("aplica y retira data-tema='oscuro' en el elemento raíz", () => {
    const raiz = crearRaizFalsa();
    aplicarTema("oscuro", raiz as unknown as HTMLElement);
    expect(raiz.getAttribute("data-tema")).toBe("oscuro");

    aplicarTema("claro", raiz as unknown as HTMLElement);
    expect(raiz.getAttribute("data-tema")).toBeNull();
  });

  it("iniciarTema aplica el tema inicial, reacciona a cambios del equipo solo en modo 'sistema' y limpia el oyente", () => {
    const almacen = crearAlmacen();
    const raiz = crearRaizFalsa();
    const media = crearMediaFalsa(false);
    const cambios: string[] = [];

    const detener = iniciarTema({
      almacen,
      raiz: raiz as unknown as HTMLElement,
      media: media as unknown as MediaQueryList,
      onCambio: (t) => cambios.push(t),
    });

    expect(raiz.getAttribute("data-tema")).toBeNull();
    expect(media.oyentesCount()).toBe(1);

    media.emitir(true);
    expect(raiz.getAttribute("data-tema")).toBe("oscuro");
    expect(cambios).toEqual(["oscuro"]);

    guardarPreferenciaTema("claro", almacen);
    aplicarTema("claro", raiz as unknown as HTMLElement);
    media.emitir(false);
    media.emitir(true);
    expect(raiz.getAttribute("data-tema")).toBeNull();
    expect(cambios).toEqual(["oscuro"]);

    detener();
    expect(media.oyentesCount()).toBe(0);
  });

  it("SCRIPT_TEMA_INICIAL incluye la clave de almacenamiento y data-tema sin eval ni HTML crudo", () => {
    expect(SCRIPT_TEMA_INICIAL).toContain(CLAVE_TEMA);
    expect(SCRIPT_TEMA_INICIAL).toContain('data-tema","oscuro"');
    expect(SCRIPT_TEMA_INICIAL).not.toContain("eval(");
  });
});

describe("SelectorTema — accesibilidad y teclado", () => {
  it("expone las tres opciones en castellano peninsular formal", () => {
    expect(OPCIONES_TEMA.map((o) => o.etiqueta)).toEqual(["Como el equipo", "Claro", "Oscuro"]);
  });

  it("el botón cerrado anuncia el tema actual y ARIA de menú", () => {
    const html = renderToString(createElement(SelectorTema, { preferenciaInicial: "oscuro" }));
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Tema: Oscuro");
    expect(html).not.toContain('role="menu"');
  });

  it("el panel abierto marca con aria-checked la opción activa", () => {
    const html = renderToString(
      createElement(PanelTema, {
        id: "panel-tema-test",
        preferencia: "claro" as PreferenciaTema,
        onElegir: () => {},
      }),
    );
    expect(html).toContain('role="menu"');
    expect(html).toContain('aria-label="Elegir tema"');
    expect(html).toContain('role="menuitemradio"');
    expect(html).toContain("Como el equipo");
    expect(html).toContain("Claro");
    expect(html).toContain("Oscuro");
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
  });

  it("siguienteIndiceTema navega con flechas, Inicio y Fin", () => {
    expect(siguienteIndiceTema(0, "ArrowDown", 3)).toBe(1);
    expect(siguienteIndiceTema(2, "ArrowDown", 3)).toBe(0);
    expect(siguienteIndiceTema(0, "ArrowUp", 3)).toBe(2);
    expect(siguienteIndiceTema(2, "Home", 3)).toBe(0);
    expect(siguienteIndiceTema(0, "End", 3)).toBe(2);
    expect(siguienteIndiceTema(1, "Enter", 3)).toBeNull();
  });

  it("en Cabecera, modoOscuro es false por defecto y solo pinta SelectorTema cuando modoOscuro=true", () => {
    const avisos = { datos: undefined, leyendo: false, falla: false, onLeer: () => {} };
    const sinModoOscuro = renderToString(
      createElement(Cabecera, {
        inicio: "/",
        etiquetaInicio: "Inicio",
        logo: createElement("i", null, "L"),
        titulo: "App",
        avisos,
        persona: { nombre: "Persona Prueba01", detalle: "Unidad" },
      }),
    );
    expect(sinModoOscuro).not.toContain("tema-wrap");
    expect(sinModoOscuro).not.toContain('aria-haspopup="menu"');

    const conModoOscuro = renderToString(
      createElement(Cabecera, {
        inicio: "/",
        etiquetaInicio: "Inicio",
        logo: createElement("i", null, "L"),
        titulo: "App",
        avisos,
        persona: { nombre: "Persona Prueba01", detalle: "Unidad" },
        modoOscuro: true,
      }),
    );
    expect(conModoOscuro).toContain("tema-wrap");
    expect(conModoOscuro.indexOf("tema-wrap")).toBeLessThan(
      conModoOscuro.indexOf('class="avisos"'),
    );
  });
});
