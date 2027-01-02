import { articulosContextuales, buscarArticulosAyuda } from "@dys/ui/ayuda";
import { describe, expect, it } from "vitest";
import {
  ARTICULOS_APGEDYS,
  etiquetaPantallaApgedys,
  NOVEDADES_APGEDYS,
  soporteApgedys,
} from "./catalogo";

describe("catálogo de ayuda de APGEDYS", () => {
  it("todos los artículos tienen identificadores únicos y contenido no vacío", () => {
    const ids = ARTICULOS_APGEDYS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const articulo of ARTICULOS_APGEDYS) {
      expect(articulo.titulo.trim().length).toBeGreaterThan(0);
      expect(articulo.resumen.trim().length).toBeGreaterThan(0);
      expect(articulo.contenido.length).toBeGreaterThan(0);
    }
  });

  it.each(["administrador", "calidad", "economia", "secretaria", "tecnico"] as const)(
    "%s tiene ayuda contextual en inicio y en /ayuda",
    (rol) => {
      for (const ruta of ["/", "/ayuda"]) {
        const contextuales = articulosContextuales(ARTICULOS_APGEDYS, ruta, rol);
        expect(contextuales.length, `sin artículos en ${ruta} para ${rol}`).toBeGreaterThan(0);
      }
    },
  );

  it("trata de usted y no contiene menciones a Access", () => {
    const textos: string[] = [];
    for (const articulo of ARTICULOS_APGEDYS) {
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
    for (const novedad of NOVEDADES_APGEDYS) {
      textos.push(novedad.titulo, novedad.resumen);
    }
    for (const tablero of [true, false]) {
      textos.push(soporteApgedys(tablero).indicaciones);
    }

    expect(textos.filter((t) => /\baccess\b/i.test(t))).toEqual([]);
    const tutea =
      /(^|[^\p{L}])(tu|tus|te|puedes|quieres|encuentras|pulsa|elige|combina|utiliza|selecciona|accede)(?![\p{L}])/iu;
    expect(textos.filter((t) => tutea.test(t))).toEqual([]);
  });

  it("permite localizar artículos por palabras clave", () => {
    const porPerfiles = buscarArticulosAyuda(ARTICULOS_APGEDYS, "perfiles", {
      rol: "economia",
    }).map((a) => a.id);
    expect(porPerfiles).toContain("perfiles-y-acceso");

    const porAtajo = buscarArticulosAyuda(ARTICULOS_APGEDYS, "atajo", {
      rol: "secretaria",
    }).map((a) => a.id);
    expect(porAtajo).toContain("referencia-centro-ayuda");
  });

  it("declara capturas web válidas bajo ayuda-capturas/*.webp", () => {
    const conCapturas = ARTICULOS_APGEDYS.filter((a) => a.capturas && a.capturas.length > 0);
    expect(conCapturas.length).toBeGreaterThanOrEqual(1);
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

  it("soporte incluye el enlace al tablero solo cuando me.tablero es verdadero", () => {
    expect(soporteApgedys(true).enlacePropuestas).toEqual({
      destino: "/desarrollo/tareas/apgedys",
      texto: "Abrir el tablero de mejoras y propuestas",
    });
    expect(soporteApgedys(false).enlacePropuestas).toBeUndefined();
  });

  it("etiquetaPantallaApgedys devuelve nombres legibles para las rutas", () => {
    expect(etiquetaPantallaApgedys("/")).toBe("Inicio");
    expect(etiquetaPantallaApgedys("/ayuda")).toBe("Centro de Ayuda");
    expect(etiquetaPantallaApgedys("/visado")).toBe("Visado de Calidad");
    expect(etiquetaPantallaApgedys("/otra")).toBe("AGEDYS");
  });
});
