import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AyudaDrawer } from "../AyudaDrawer";
import {
  type ArticuloAyuda,
  articulosContextuales,
  buscarArticulosAyuda,
  type CapturaAyuda,
  coincideRutaAyuda,
  ETIQUETAS_CATEGORIA,
  filtrarPorRol,
  normalizarTextoAyuda,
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
});

describe("CentroAyuda (SSR)", () => {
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
