import { articulosContextuales, buscarArticulosAyuda } from "@dys/ui/ayuda";
import { describe, expect, it } from "vitest";
import {
  ARTICULOS_SEGURIDAD,
  etiquetaPantallaSeguridad,
  NOVEDADES_SEGURIDAD,
  soporteSeguridad,
} from "./catalogo";

describe("catálogo de ayuda de Seguridad", () => {
  it("todos los artículos tienen identificadores únicos y contenido no vacío", () => {
    const ids = ARTICULOS_SEGURIDAD.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const articulo of ARTICULOS_SEGURIDAD) {
      expect(articulo.titulo.trim().length).toBeGreaterThan(0);
      expect(articulo.resumen.trim().length).toBeGreaterThan(0);
      expect(articulo.contenido.length).toBeGreaterThan(0);
    }
  });

  it.each(["administrador", "miembro"] as const)(
    "%s tiene ayuda contextual en inicio, /buscador, /registros/:idTipo/:id, /relaciones, /anexos-inalcanzables y /ayuda",
    (rol) => {
      for (const ruta of [
        "/",
        "/buscador",
        "/registros/13/1",
        "/relaciones",
        "/anexos-inalcanzables",
        "/ayuda",
      ]) {
        const contextuales = articulosContextuales(ARTICULOS_SEGURIDAD, ruta, rol);
        expect(contextuales.length, `sin artículos en ${ruta} para ${rol}`).toBeGreaterThan(0);
      }
    },
  );

  it("trata de usted y no contiene menciones a Access", () => {
    const textos: string[] = [];
    for (const articulo of ARTICULOS_SEGURIDAD) {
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
    for (const novedad of NOVEDADES_SEGURIDAD) {
      textos.push(novedad.titulo, novedad.resumen);
    }
    for (const tablero of [true, false]) {
      textos.push(soporteSeguridad(tablero).indicaciones);
    }

    expect(textos.filter((t) => /\baccess\b/i.test(t))).toEqual([]);
    const tutea =
      /(^|[^\p{L}])(tu|tus|te|puedes|quieres|encuentras|pulsa|elige|combina|utiliza|selecciona|accede)(?![\p{L}])/iu;
    expect(textos.filter((t) => tutea.test(t))).toEqual([]);
  });

  it("permite localizar artículos por palabras clave", () => {
    const porPerfiles = buscarArticulosAyuda(ARTICULOS_SEGURIDAD, "perfiles", {
      rol: "miembro",
    }).map((a) => a.id);
    expect(porPerfiles).toContain("perfiles-y-acceso");

    const porBuscador = buscarArticulosAyuda(ARTICULOS_SEGURIDAD, "excel", {
      rol: "miembro",
    }).map((a) => a.id);
    expect(porBuscador).toContain("buscador-unificado-y-avanzado");

    const porAtajo = buscarArticulosAyuda(ARTICULOS_SEGURIDAD, "atajo", {
      rol: "administrador",
    }).map((a) => a.id);
    expect(porAtajo).toContain("referencia-centro-ayuda");

    const porFicha = buscarArticulosAyuda(ARTICULOS_SEGURIDAD, "cifrado", {
      rol: "miembro",
    }).map((a) => a.id);
    expect(porFicha).toContain("ficha-registro-y-adjuntos");

    const porRelaciones = buscarArticulosAyuda(ARTICULOS_SEGURIDAD, "bidireccional", {
      rol: "miembro",
    }).map((a) => a.id);
    expect(porRelaciones).toContain("registros-con-relaciones");

    const porInalcanzables = buscarArticulosAyuda(ARTICULOS_SEGURIDAD, "inalcanzables", {
      rol: "administrador",
    }).map((a) => a.id);
    expect(porInalcanzables).toContain("anexos-inalcanzables");
  });

  it("declara capturas web válidas bajo ayuda-capturas/*.webp", () => {
    const conCapturas = ARTICULOS_SEGURIDAD.filter((a) => a.capturas && a.capturas.length > 0);
    expect(conCapturas.length).toBeGreaterThanOrEqual(2);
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
    expect(soporteSeguridad(true).enlacePropuestas).toEqual({
      destino: "/desarrollo/tareas/seguridad",
      texto: "Abrir el tablero de mejoras y propuestas",
    });
    expect(soporteSeguridad(false).enlacePropuestas).toBeUndefined();
  });

  it("etiquetaPantallaSeguridad devuelve nombres legibles para las rutas", () => {
    expect(etiquetaPantallaSeguridad("/")).toBe("Inicio");
    expect(etiquetaPantallaSeguridad("/buscador")).toBe("Buscador unificado");
    expect(etiquetaPantallaSeguridad("/registros/13/1")).toBe("Ficha de registro");
    expect(etiquetaPantallaSeguridad("/relaciones")).toBe("Registros con relaciones");
    expect(etiquetaPantallaSeguridad("/anexos-inalcanzables")).toBe("Anexos inalcanzables");
    expect(etiquetaPantallaSeguridad("/ayuda")).toBe("Centro de Ayuda");
    expect(etiquetaPantallaSeguridad("/otra")).toBe("Seguridad");
  });
});
