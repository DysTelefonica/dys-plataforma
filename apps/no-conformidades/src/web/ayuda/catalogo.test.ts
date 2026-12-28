import { articulosContextuales, buscarArticulosAyuda } from "@dys/ui/ayuda";
import { describe, expect, it } from "vitest";
import {
  ARTICULOS_NO_CONFORMIDADES,
  etiquetaPantallaNc,
  NOVEDADES_NO_CONFORMIDADES,
  soporteNoConformidades,
} from "./catalogo";

const RUTAS_CALIDAD = [
  "/",
  "/proyecto",
  "/proyecto/12",
  "/proyecto/12/editar",
  "/nueva",
  "/proyecto/12/vinculada",
  "/seguimiento",
  "/seguimiento-auditorias",
  "/auditorias",
  "/nueva-auditoria",
  "/tipos",
  "/indicadores",
] as const;

const RUTAS_TECNICO = ["/", "/proyecto", "/proyecto/12", "/seguimiento"] as const;

const RUTAS_RESTRINGIDAS = [
  "/proyecto/12/editar",
  "/nueva",
  "/proyecto/12/vinculada",
  "/seguimiento-auditorias",
  "/auditorias",
  "/nueva-auditoria",
  "/tipos",
  "/indicadores",
] as const;

describe("catálogo de ayuda de No Conformidades", () => {
  it("todos los artículos tienen identificadores únicos y contenido no vacío", () => {
    const ids = ARTICULOS_NO_CONFORMIDADES.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const articulo of ARTICULOS_NO_CONFORMIDADES) {
      expect(articulo.titulo.trim().length).toBeGreaterThan(0);
      expect(articulo.resumen.trim().length).toBeGreaterThan(0);
      expect(articulo.contenido.length).toBeGreaterThan(0);
    }
  });

  it.each(["administrador", "calidad"] as const)(
    "%s tiene ayuda contextual en todas las rutas principales",
    (rol) => {
      for (const ruta of RUTAS_CALIDAD) {
        const contextuales = articulosContextuales(ARTICULOS_NO_CONFORMIDADES, ruta, rol);
        expect(contextuales.length, `sin artículos en ${ruta} para ${rol}`).toBeGreaterThan(0);
      }
    },
  );

  it("técnico ve guías en rutas abiertas y nunca en rutas exclusivas de Calidad/administradores", () => {
    for (const ruta of RUTAS_TECNICO) {
      expect(
        articulosContextuales(ARTICULOS_NO_CONFORMIDADES, ruta, "tecnico").length,
      ).toBeGreaterThan(0);
    }
    for (const ruta of RUTAS_RESTRINGIDAS) {
      expect(
        articulosContextuales(ARTICULOS_NO_CONFORMIDADES, ruta, "tecnico"),
        `artículo indebido en ${ruta} para tecnico`,
      ).toEqual([]);
    }
    const todoTecnico = buscarArticulosAyuda(ARTICULOS_NO_CONFORMIDADES, "", { rol: "tecnico" });
    expect(todoTecnico.every((a) => !a.roles || a.roles.includes("tecnico"))).toBe(true);
  });

  it("trata de usted, y no contiene ninguna referencia a Access ni a versiones anteriores", () => {
    const textos: string[] = [];
    for (const articulo of ARTICULOS_NO_CONFORMIDADES) {
      textos.push(
        articulo.id,
        articulo.titulo,
        articulo.resumen,
        ...(articulo.palabrasClave ?? []),
        ...(articulo.pasos ?? []),
        ...articulo.contenido,
        ...(articulo.capturas ?? []).flatMap((c) => [c.src, c.alt, c.pie]),
      );
    }
    for (const novedad of NOVEDADES_NO_CONFORMIDADES) {
      textos.push(novedad.titulo, novedad.resumen);
    }
    const conAccess = textos.filter((t) => /access/i.test(t));
    expect(conAccess).toEqual([]);
    // Las aplicaciones tratan de usted.
    for (const tablero of [true, false]) textos.push(soporteNoConformidades(tablero).indicaciones);
    const tutea =
      /(^|[^\p{L}])(tu|tus|te|puedes|quieres|encuentras|pulsa|elige|combina|utiliza|selecciona|accede)(?![\p{L}])/iu;
    expect(textos.filter((t) => tutea.test(t))).toEqual([]);
  });

  it("permite localizar artículos por palabras clave web", () => {
    const porExcel = buscarArticulosAyuda(ARTICULOS_NO_CONFORMIDADES, "excel", {
      rol: "calidad",
    }).map((a) => a.id);
    expect(porExcel).toContain("buscar-nc-proyecto");
    expect(porExcel).toContain("informe-indicadores");

    const porFiltros = buscarArticulosAyuda(ARTICULOS_NO_CONFORMIDADES, "filtros", {
      rol: "tecnico",
    }).map((a) => a.id);
    expect(porFiltros).toContain("buscar-nc-proyecto");
  });

  it("declara capturas web válidas bajo ayuda-capturas/*.webp en artículos clave", () => {
    const conCapturas = ARTICULOS_NO_CONFORMIDADES.filter(
      (a) => a.capturas && a.capturas.length > 0,
    );
    expect(conCapturas.length).toBeGreaterThanOrEqual(7);
    const prefijo = `${import.meta.env.BASE_URL}ayuda-capturas/`;
    for (const articulo of conCapturas) {
      for (const captura of articulo.capturas ?? []) {
        expect(captura.src.startsWith(prefijo)).toBe(true);
        expect(captura.src.endsWith(".webp")).toBe(true);
        expect(captura.alt.trim().length).toBeGreaterThan(0);
        expect(captura.pie.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("soporte incluye el enlace al panel de tareas solo cuando me.tablero es verdadero", () => {
    expect(soporteNoConformidades(true).enlacePropuestas).toEqual({
      destino: "/desarrollo/tareas/nc",
      texto: "Abrir el tablero de mejoras y propuestas",
    });
    expect(soporteNoConformidades(false).enlacePropuestas).toBeUndefined();
  });

  it("etiquetaPantallaNc devuelve nombres legibles para rutas conocidas", () => {
    expect(etiquetaPantallaNc("/")).toBe("Inicio");
    expect(etiquetaPantallaNc("/proyecto/45")).toBe("Ficha de no conformidad");
    expect(etiquetaPantallaNc("/proyecto/45/editar")).toBe("Edición de no conformidad");
    expect(etiquetaPantallaNc("/ayuda")).toBe("Centro de Ayuda");
  });
});
