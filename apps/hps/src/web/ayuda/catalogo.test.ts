import { articulosContextuales, buscarArticulosAyuda } from "@dys/ui/ayuda";
import { describe, expect, it } from "vitest";
import { ARTICULOS_HPS, etiquetaPantallaHps, NOVEDADES_HPS, soporteHps } from "./catalogo";

describe("catálogo de ayuda de HPS", () => {
  it("todos los artículos tienen identificadores únicos y contenido no vacío", () => {
    const ids = ARTICULOS_HPS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const articulo of ARTICULOS_HPS) {
      expect(articulo.titulo.trim().length).toBeGreaterThan(0);
      expect(articulo.resumen.trim().length).toBeGreaterThan(0);
      expect(articulo.contenido.length).toBeGreaterThan(0);
    }
  });

  it.each(["administrador", "calidad"] as const)(
    "%s tiene ayuda contextual en inicio y en /ayuda",
    (rol) => {
      for (const ruta of ["/", "/ayuda"]) {
        const contextuales = articulosContextuales(ARTICULOS_HPS, ruta, rol);
        expect(contextuales.length, `sin artículos en ${ruta} para ${rol}`).toBeGreaterThan(0);
      }
    },
  );

  it("trata de usted y no contiene menciones a Access", () => {
    const textos: string[] = [];
    for (const articulo of ARTICULOS_HPS) {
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
    for (const novedad of NOVEDADES_HPS) {
      textos.push(novedad.titulo, novedad.resumen);
    }
    for (const tablero of [true, false]) {
      textos.push(soporteHps(tablero).indicaciones);
    }

    expect(textos.filter((t) => /\baccess\b/i.test(t))).toEqual([]);
    const tutea =
      /(^|[^\p{L}])(tu|tus|te|puedes|quieres|encuentras|pulsa|elige|combina|utiliza|selecciona|accede)(?![\p{L}])/iu;
    expect(textos.filter((t) => tutea.test(t))).toEqual([]);
  });

  it("permite localizar artículos por palabras clave", () => {
    const porPerfiles = buscarArticulosAyuda(ARTICULOS_HPS, "perfiles", {
      rol: "calidad",
    }).map((a) => a.id);
    expect(porPerfiles).toContain("perfiles-y-acceso");

    const porAtajo = buscarArticulosAyuda(ARTICULOS_HPS, "atajo", {
      rol: "administrador",
    }).map((a) => a.id);
    expect(porAtajo).toContain("referencia-centro-ayuda");
  });

  it("declara capturas web válidas bajo ayuda-capturas/*.webp", () => {
    const conCapturas = ARTICULOS_HPS.filter((a) => a.capturas && a.capturas.length > 0);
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
    expect(soporteHps(true).enlacePropuestas).toEqual({
      destino: "/desarrollo/tareas/hps",
      texto: "Abrir el tablero de mejoras y propuestas",
    });
    expect(soporteHps(false).enlacePropuestas).toBeUndefined();
  });

  it("etiquetaPantallaHps devuelve nombres legibles para las rutas", () => {
    expect(etiquetaPantallaHps("/")).toBe("Inicio");
    expect(etiquetaPantallaHps("/ayuda")).toBe("Centro de Ayuda");
    expect(etiquetaPantallaHps("/otra")).toBe("HPS");
  });
});
