import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cabecera } from "../Cabecera";
import {
  consultarDespliegue,
  formatearDespliegue,
  limpiarCacheDespliegue,
  urlSalud,
} from "../despliegue";
import { PanelAplicaciones } from "../SelectorAplicaciones";

afterEach(() => {
  vi.unstubAllGlobals();
  limpiarCacheDespliegue();
});

describe("urlSalud", () => {
  it("normaliza la barra final según la ruta base de cada aplicación", () => {
    expect(urlSalud("/")).toBe("/api/healthz");
    expect(urlSalud("/expedientes/")).toBe("/expedientes/api/healthz");
    expect(urlSalud("/nc")).toBe("/nc/api/healthz");
    expect(urlSalud("/desarrollo/")).toBe("/desarrollo/api/healthz");
  });
});

describe("formatearDespliegue", () => {
  it("formatea fechas ISO en hora de Madrid (invierno CET y verano CEST)", () => {
    const invierno = formatearDespliegue("2026-12-29T13:15:00Z", "4355014abcdef");
    expect(invierno).toEqual({
      iso: "2026-12-29T13:15:00Z",
      corto: "29/12 14:15",
      detalle: "Último despliegue: 29/12/2026 14:15 · 4355014",
      commit: "4355014",
    });

    const verano = formatearDespliegue("2026-07-15T10:05:00Z", "dev");
    expect(verano).toEqual({
      iso: "2026-07-15T10:05:00Z",
      corto: "15/07 12:05",
      detalle: "Último despliegue: 15/07/2026 12:05",
      commit: null,
    });
  });

  it("descarta valores no ISO o vacíos", () => {
    expect(formatearDespliegue(undefined)).toBeNull();
    expect(formatearDespliegue("")).toBeNull();
    expect(formatearDespliegue("dev")).toBeNull();
    expect(formatearDespliegue("2026-12-29")).toBeNull();
    expect(formatearDespliegue("2026-99-99T99:99:00Z")).toBeNull();
  });
});

describe("consultarDespliegue", () => {
  it("lee despliegue y commit de /api/healthz y tolera errores sin lanzar", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "ok",
          commit: "4355014000000000000000000000000000000000",
          despliegue: "2026-12-29T13:15:00Z",
        }),
      }),
    );
    const info = await consultarDespliegue("/expedientes/api/healthz");
    expect(info?.corto).toBe("29/12 14:15");
    expect(info?.commit).toBe("4355014");

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("red caída")));
    expect(await consultarDespliegue("/api/healthz")).toBeNull();
  });
});

describe("Cabecera y PanelAplicaciones con despliegue", () => {
  const baseProps = {
    inicio: "/",
    etiquetaInicio: "Inicio",
    logo: createElement("span", null, "L"),
    titulo: "Aplicación",
    avisos: {
      datos: { noLeidos: 0, avisos: [] },
      leyendo: false,
      falla: false,
      onLeer: () => {},
    },
    persona: { nombre: "Ana Ruiz", detalle: "Calidad" },
  };

  it("sin despliegue no añade el distintivo ni rompe el marcado previo", () => {
    const html = renderToStaticMarkup(createElement(Cabecera, baseProps));
    expect(html).not.toContain("top-despliegue");
    expect(html).not.toContain("data-despliegue");
  });

  it("con despliegue ISO pinta el distintivo en hora de Madrid y el pie del selector", () => {
    const html = renderToStaticMarkup(
      createElement(Cabecera, { ...baseProps, despliegue: "2026-12-29T13:15:00Z" }),
    );
    expect(html).toContain('class="top-despliegue num"');
    expect(html).toContain("29/12 14:15");
    expect(html).toContain('data-despliegue="2026-12-29T13:15:00Z"');

    const panel = renderToStaticMarkup(
      createElement(PanelAplicaciones, {
        clave: "expedientes",
        aplicaciones: [],
        onElegir: () => {},
        despliegue: formatearDespliegue("2026-12-29T13:15:00Z", "4355014"),
      }),
    );
    expect(panel).toContain('class="apps-despliegue num"');
    expect(panel).toContain("Último despliegue: 29/12/2026 14:15 · 4355014");
  });
});
