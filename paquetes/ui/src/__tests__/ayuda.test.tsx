import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AyudaDrawer, calcularTechoPanel, esElementoEditable } from "../AyudaDrawer";
import {
  type ArticuloAyuda,
  accionTecladoAyuda,
  articulosContextuales,
  buscarArticulosAyuda,
  type CapturaAyuda,
  coincideRutaAyuda,
  ETIQUETAS_CATEGORIA,
  filtrarPorRol,
  formatearFechaNovedad,
  hayDialogoModalAbierto,
  normalizarTextoAyuda,
  TEXTO_SIN_GUIAS_PANTALLA,
} from "../ayuda";
import { CentroAyuda } from "../CentroAyuda";
import { TRAZOS_COMUNES } from "../Icon";

type RolPrueba = "administrador" | "calidad" | "tecnico";

const CAPTURA_INICIO: CapturaAyuda = {
  src: "/ayuda-capturas/inicio.webp",
  alt: "Pantalla de inicio con accesos rápidos",
  pie: "Vista general de la pantalla de inicio.",
};

const ARTICULOS: readonly ArticuloAyuda<RolPrueba>[] = [
  {
    id: "inicio",
    titulo: "Primeros pasos en la aplicación",
    resumen: "Cómo moverse por el menú y encontrar los expedientes.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: ["menu", "navegacion", "inicio"],
    capturas: [CAPTURA_INICIO],
    contenido: ["Usa el menú lateral para acceder a cada área."],
    revisado: { "src/web/Inicio.tsx": "0123456789ab" },
  },
  {
    id: "ficha-explicacion",
    titulo: "Ciclo de vida de una ficha",
    resumen: "Qué significa cada estado desde la apertura al cierre.",
    categoria: "explicacion",
    rutas: ["/proyecto/:id"],
    contenido: ["Las fichas pasan por abierta, en curso y cerrada."],
  },
  {
    id: "ficha-como-hacer",
    titulo: "Cómo editar una ficha de proyecto",
    resumen: "Pasos para actualizar responsables y fechas.",
    categoria: "como-hacer",
    rutas: ["/proyecto/:id", "/proyecto/:id/editar"],
    roles: ["administrador", "calidad"],
    palabrasClave: ["excel", "responsables", "modificar"],
    pasos: ["Pulsa Editar", "Actualiza los datos", "Guarda los cambios"],
    contenido: ["Solo Calidad y administradores pueden guardar cambios."],
  },
  {
    id: "ficha-referencia",
    titulo: "Campos de la ficha",
    resumen: "Descripción de código, tipología y eficacia.",
    categoria: "referencia",
    rutas: ["/proyecto/:id"],
    contenido: ["El código se genera automáticamente al dar de alta."],
  },
];

describe("ayuda — utilidades puras", () => {
  it("normalizarTextoAyuda quita tildes, pasa a minúsculas y colapsa espacios", () => {
    expect(normalizarTextoAyuda("  Árbol   de  Tipologías  Ñu  ")).toBe("arbol de tipologias nu");
    expect(normalizarTextoAyuda("")).toBe("");
  });

  it("coincideRutaAyuda soporta rutas exactas, parámetros :id y barras finales", () => {
    expect(coincideRutaAyuda("/", "/")).toBe(true);
    expect(coincideRutaAyuda("/nueva", "/nueva/")).toBe(true);
    expect(coincideRutaAyuda("/proyecto/:id", "/proyecto/42")).toBe(true);
    expect(coincideRutaAyuda("/proyecto/:id/editar", "/proyecto/42/editar/")).toBe(true);
    expect(coincideRutaAyuda("/proyecto/:id", "/proyecto/42/editar")).toBe(false);
    expect(coincideRutaAyuda("/proyecto/:id", "/proyecto/")).toBe(false);
    expect(coincideRutaAyuda("/", "/proyecto")).toBe(false);
  });

  it("filtrarPorRol muestra elementos sin roles a todos y restringe los que tienen roles", () => {
    expect(filtrarPorRol(ARTICULOS, "tecnico").map((a) => a.id)).toEqual([
      "inicio",
      "ficha-explicacion",
      "ficha-referencia",
    ]);
    expect(filtrarPorRol(ARTICULOS, "calidad").map((a) => a.id)).toEqual([
      "inicio",
      "ficha-explicacion",
      "ficha-como-hacer",
      "ficha-referencia",
    ]);
    expect(filtrarPorRol(ARTICULOS).map((a) => a.id)).toEqual([
      "inicio",
      "ficha-explicacion",
      "ficha-referencia",
    ]);
  });

  it("articulosContextuales filtra por ruta y rol y prioriza como-hacer y referencia", () => {
    expect(articulosContextuales(ARTICULOS, "/proyecto/99", "calidad").map((a) => a.id)).toEqual([
      "ficha-como-hacer",
      "ficha-referencia",
      "ficha-explicacion",
    ]);
    expect(articulosContextuales(ARTICULOS, "/proyecto/99", "tecnico").map((a) => a.id)).toEqual([
      "ficha-referencia",
      "ficha-explicacion",
    ]);
    expect(articulosContextuales(ARTICULOS, "/desconocida", "calidad")).toEqual([]);
  });

  it("buscarArticulosAyuda filtra por rol, categoría y tokens y prioriza título y palabras clave", () => {
    expect(buscarArticulosAyuda(ARTICULOS, "", { rol: "tecnico" }).map((a) => a.id)).toEqual([
      "inicio",
      "ficha-explicacion",
      "ficha-referencia",
    ]);
    expect(
      buscarArticulosAyuda(ARTICULOS, "", { rol: "calidad", categoria: "referencia" }).map(
        (a) => a.id,
      ),
    ).toEqual(["ficha-referencia"]);
    expect(buscarArticulosAyuda(ARTICULOS, "excel", { rol: "calidad" }).map((a) => a.id)).toEqual([
      "ficha-como-hacer",
    ]);
    expect(buscarArticulosAyuda(ARTICULOS, "excel", { rol: "tecnico" })).toEqual([]);
    expect(
      buscarArticulosAyuda(ARTICULOS, "eficacia codigo", { rol: "tecnico" }).map((a) => a.id),
    ).toEqual(["ficha-referencia"]);
  });

  it("expone las etiquetas de las cuatro categorías", () => {
    expect(ETIQUETAS_CATEGORIA).toEqual({
      "primeros-pasos": "Primeros pasos",
      "como-hacer": "Cómo hacer…",
      referencia: "Referencia",
      explicacion: "Explicación",
    });
  });
});

describe("formatearFechaNovedad", () => {
  it("muestra año y mes, y año, mes y día, en castellano", () => {
    expect(formatearFechaNovedad("2026-12")).toBe("diciembre de 2026");
    expect(formatearFechaNovedad("2026-12-01")).toBe("1 de diciembre de 2026");
    expect(formatearFechaNovedad("2027-01-31")).toBe("31 de enero de 2027");
    expect(formatearFechaNovedad("2024-02-29")).toBe("29 de febrero de 2024");
  });

  it("deja el texto tal cual si no tiene esa forma o no es una fecha real", () => {
    for (const crudo of [
      "próximamente",
      "2026",
      "2026-13",
      "2026-00",
      "2026-02-30",
      "2025-02-29",
      "2026-12-01T23:30:00Z",
      "1/12/2026",
      "",
    ]) {
      expect(formatearFechaNovedad(crudo)).toBe(crudo);
    }
  });
});

describe("hayDialogoModalAbierto", () => {
  const raizCon = (...coincidencias: string[]) => ({
    querySelector: (selector: string) =>
      coincidencias.some((c) =>
        selector
          .split(",")
          .map((p) => p.trim())
          .includes(c),
      )
        ? {}
        : null,
  });

  it("detecta un <dialog> abierto como modal y un role=dialog con aria-modal", () => {
    expect(hayDialogoModalAbierto(raizCon("dialog[open]:modal"))).toBe(true);
    expect(hayDialogoModalAbierto(raizCon('[role="dialog"][aria-modal="true"]'))).toBe(true);
  });

  it("no detecta nada si no hay diálogos modales", () => {
    expect(hayDialogoModalAbierto(raizCon())).toBe(false);
  });
});

describe("accionTecladoAyuda", () => {
  const base = {
    tecla: "?",
    ctrl: false,
    meta: false,
    alt: false,
    abierto: false,
    campoEditable: false,
    modalAbierto: false,
  };

  it("«?» alterna el panel fuera de campos editables", () => {
    expect(accionTecladoAyuda(base)).toBe("alternar");
    expect(accionTecladoAyuda({ ...base, abierto: true })).toBe("alternar");
  });

  it("«?» no hace nada en campos editables ni con Ctrl, Meta o Alt", () => {
    expect(accionTecladoAyuda({ ...base, campoEditable: true })).toBeNull();
    expect(accionTecladoAyuda({ ...base, ctrl: true })).toBeNull();
    expect(accionTecladoAyuda({ ...base, meta: true })).toBeNull();
    expect(accionTecladoAyuda({ ...base, alt: true })).toBeNull();
  });

  it("«?» no hace nada con un diálogo modal abierto, esté el panel abierto o no", () => {
    expect(accionTecladoAyuda({ ...base, modalAbierto: true })).toBeNull();
    expect(accionTecladoAyuda({ ...base, modalAbierto: true, abierto: true })).toBeNull();
  });

  it("Escape cierra el panel abierto, también desde un campo editable", () => {
    expect(accionTecladoAyuda({ ...base, tecla: "Escape", abierto: true })).toBe("cerrar");
    expect(
      accionTecladoAyuda({ ...base, tecla: "Escape", abierto: true, campoEditable: true }),
    ).toBe("cerrar");
  });

  it("Escape no hace nada con el panel cerrado", () => {
    expect(accionTecladoAyuda({ ...base, tecla: "Escape" })).toBeNull();
  });

  it("Escape con un diálogo modal abierto lo cierra el diálogo y no cambia el panel", () => {
    expect(
      accionTecladoAyuda({ ...base, tecla: "Escape", abierto: true, modalAbierto: true }),
    ).toBeNull();
  });

  it("otras teclas no hacen nada", () => {
    expect(accionTecladoAyuda({ ...base, tecla: "a" })).toBeNull();
  });

  it("con atajoActivo en false ignora «?» pero mantiene Escape para cerrar", () => {
    expect(accionTecladoAyuda({ ...base, tecla: "?", atajoActivo: false })).toBeNull();
    expect(
      accionTecladoAyuda({ ...base, tecla: "?", abierto: true, atajoActivo: false }),
    ).toBeNull();
    expect(
      accionTecladoAyuda({ ...base, tecla: "Escape", abierto: true, atajoActivo: false }),
    ).toBe("cerrar");
  });
});

describe("AyudaDrawer (SSR)", () => {
  it("pinta el botón cerrado en la cabecera con icono de ayuda y accesibilidad", () => {
    const html = renderToString(
      <AyudaDrawer
        articulos={ARTICULOS}
        rutaActual="/proyecto/12"
        rol="calidad"
        etiquetaPantalla="Ficha de proyecto"
        etiquetaRol="Calidad"
      />,
    );
    expect(html).toContain('class="iconbtn"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="panel-ayuda-contextual"');
    expect(html).toContain('title="Ayuda de esta pantalla (?)"');
    expect(html).toContain(`<path d="${TRAZOS_COMUNES.help}"`);
    expect(html).toContain('<span class="sr">Ayuda de esta pantalla</span>');
    expect(html).not.toContain('id="panel-ayuda-contextual"');
  });

  it("esElementoEditable distingue entradas de texto de casillas y controles no editables", () => {
    const elemento = (tagName: string, extra: Record<string, unknown> = {}) =>
      ({ tagName, ...extra }) as unknown as Element;

    expect(esElementoEditable(null)).toBe(false);
    expect(esElementoEditable(elemento("BUTTON"))).toBe(false);
    expect(esElementoEditable(elemento("DIV"))).toBe(false);

    for (const tipo of [
      "checkbox",
      "radio",
      "button",
      "submit",
      "reset",
      "image",
      "file",
      "color",
      "range",
    ]) {
      expect(esElementoEditable(elemento("INPUT", { type: tipo })), `input[type=${tipo}]`).toBe(
        false,
      );
    }

    for (const tipo of ["text", "search", "email", "password", "url", "tel", "number", "date"]) {
      expect(esElementoEditable(elemento("INPUT", { type: tipo })), `input[type=${tipo}]`).toBe(
        true,
      );
    }

    expect(esElementoEditable(elemento("TEXTAREA"))).toBe(true);
    expect(esElementoEditable(elemento("SELECT"))).toBe(true);
    expect(esElementoEditable(elemento("DIV", { isContentEditable: true }))).toBe(true);
  });

  it("el aviso de respaldo trata de usted", () => {
    expect(TEXTO_SIN_GUIAS_PANTALLA).toBe(
      "No hay guías específicas para esta pantalla. Le mostramos los primeros pasos:",
    );
  });

  it("calcularTechoPanel mide el borde inferior real de la cabecera (con y sin franja de suplantación)", () => {
    const botonConCabecera = (bottom: number) =>
      ({
        closest: (selector: string) =>
          selector === "header"
            ? ({ getBoundingClientRect: () => ({ bottom }) } as HTMLElement)
            : null,
      }) as unknown as HTMLElement;

    expect(calcularTechoPanel(botonConCabecera(59))).toBe(59);
    expect(calcularTechoPanel(botonConCabecera(102.4))).toBe(103);
    expect(calcularTechoPanel(botonConCabecera(138))).toBe(138);
    expect(calcularTechoPanel(botonConCabecera(-12))).toBe(0);

    const botonSinCabecera = { closest: () => null } as unknown as HTMLElement;
    expect(calcularTechoPanel(botonSinCabecera)).toBeUndefined();
    expect(calcularTechoPanel(null)).toBeUndefined();
  });
});

describe("CentroAyuda (SSR)", () => {
  it("sin resultados trata de usted", () => {
    const html = renderToString(<CentroAyuda aplicacion="No Conformidades" articulos={[]} />);
    expect(html).toContain(
      "Pruebe con otro término o limpie los filtros para ver todo el catálogo disponible.",
    );
    expect(html).not.toContain("Prueba con");
  });

  it("muestra la fecha de la novedad en castellano y conserva el valor original en dateTime", () => {
    const html = renderToString(
      <CentroAyuda
        aplicacion="X"
        articulos={ARTICULOS}
        novedades={[
          { fecha: "2026-12", titulo: "A", resumen: "a" },
          { fecha: "2026-12-01", titulo: "B", resumen: "b" },
          { fecha: "pronto", titulo: "C", resumen: "c" },
        ]}
      />,
    );
    expect(html).toContain('dateTime="2026-12"');
    expect(html).toMatch(/>diciembre de 2026<\/time>/);
    expect(html).toContain('dateTime="2026-12-01"');
    expect(html).toMatch(/>1 de diciembre de 2026<\/time>/);
    expect(html).toMatch(/dateTime="pronto"[^>]*>pronto<\/time>/);
  });

  it("pinta cabecera, buscador, filtros, artículos con capturas, novedades y soporte sin menciones legadas", () => {
    const html = renderToString(
      <CentroAyuda
        aplicacion="No Conformidades"
        articulos={ARTICULOS}
        novedades={[
          {
            fecha: "2026-12-01",
            titulo: "Nueva ayuda integrada",
            resumen: "Guías accesibles desde cada pantalla.",
          },
        ]}
        soporte={{
          canal: "Equipo de Calidad",
          indicaciones: "Indica la pantalla y el código de la ficha.",
          enlacePropuestas: {
            destino: "/desarrollo/tareas/nc",
            texto: "Abrir Mejoras y propuestas",
          },
        }}
        rol="tecnico"
        etiquetaRol="Técnico"
        rutaOrigen="/proyecto"
      />,
    );

    expect(html).toContain("<h1>Ayuda de No Conformidades</h1>");
    expect(html).toContain('type="search"');
    expect(html).toContain("Primeros pasos");
    expect(html).toContain("Cómo hacer…");
    expect(html).toContain("Referencia");
    expect(html).toContain("Explicación");
    expect(html).toContain("Campos de la ficha");
    expect(html).not.toContain("Cómo editar una ficha de proyecto");
    expect(html).toContain('<figure class="ayuda-captura">');
    expect(html).toContain('src="/ayuda-capturas/inicio.webp"');
    expect(html).toContain('alt="Pantalla de inicio con accesos rápidos"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain("<figcaption>Vista general de la pantalla de inicio.</figcaption>");
    expect(html).toContain('<dialog class="ayuda-visor"');
    expect(html.toLowerCase()).not.toContain("access");
    expect(html.toLowerCase()).not.toContain("versión anterior");
    expect(html).not.toContain("ayuda-chip");
    expect(html).toContain("Novedades");
    expect(html).toContain("Nueva ayuda integrada");
    expect(html).toContain("Soporte e incidencias");
    expect(html).toContain("Técnico");
    expect(html).toContain("/proyecto");
    expect(html).toContain("/desarrollo/tareas/nc");
  });
});
