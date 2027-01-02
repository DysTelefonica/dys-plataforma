import { articulosContextuales, buscarArticulosAyuda } from "@dys/ui/ayuda";
import { describe, expect, it } from "vitest";
import { NOMBRE_TIPO } from "../../shared/solicitudes";
import {
  ARTICULOS_CONDOR,
  etiquetaPantallaCondor,
  NOVEDADES_CONDOR,
  soporteCondor,
} from "./catalogo";

describe("catálogo de ayuda de Condor", () => {
  it("todos los artículos tienen identificadores únicos y contenido no vacío", () => {
    const ids = ARTICULOS_CONDOR.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const articulo of ARTICULOS_CONDOR) {
      expect(articulo.titulo.trim().length).toBeGreaterThan(0);
      expect(articulo.resumen.trim().length).toBeGreaterThan(0);
      expect(articulo.contenido.length).toBeGreaterThan(0);
    }
  });

  it.each(["administrador", "calidad", "tecnico"] as const)(
    "%s tiene ayuda contextual en todas las pantallas",
    (rol) => {
      for (const ruta of [
        "/",
        "/solicitudes",
        "/solicitudes/1001",
        "/peticiones",
        "/peticiones/1",
        "/expedientes",
        "/expedientes/412",
        "/registros/cambios",
        "/registros/errores",
        "/pantallas/solicitud-nueva",
        "/ayuda",
      ]) {
        const contextuales = articulosContextuales(ARTICULOS_CONDOR, ruta, rol);
        expect(contextuales.length, `sin artículos en ${ruta} para ${rol}`).toBeGreaterThan(0);
      }
    },
  );

  it("la ayuda de los registros solo la ve el Administrador", () => {
    for (const ruta of ["/registros/cambios", "/registros/errores"]) {
      const ve = (rol: "administrador" | "calidad" | "tecnico") =>
        articulosContextuales(ARTICULOS_CONDOR, ruta, rol).map((a) => a.id);
      expect(ve("administrador")).toEqual(["consultar-registros", "perfiles-y-acceso"]);
      expect(ve("calidad")).toEqual(["perfiles-y-acceso"]);
      expect(ve("tecnico")).toEqual(["perfiles-y-acceso"]);
    }
  });

  it("la ayuda de la búsqueda de expedientes solo la ve el Administrador", () => {
    const ve = (rol: "administrador" | "calidad" | "tecnico") =>
      articulosContextuales(ARTICULOS_CONDOR, "/expedientes", rol).map((a) => a.id);
    expect(ve("administrador")).toEqual(["buscar-expedientes", "perfiles-y-acceso"]);
    expect(ve("calidad")).toEqual(["perfiles-y-acceso"]);
    expect(ve("tecnico")).toEqual(["perfiles-y-acceso"]);
  });

  it("trata de usted y no contiene menciones a Access", () => {
    const textos: string[] = [];
    for (const articulo of ARTICULOS_CONDOR) {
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
    for (const novedad of NOVEDADES_CONDOR) {
      textos.push(novedad.titulo, novedad.resumen);
    }
    for (const tablero of [true, false]) {
      textos.push(soporteCondor(tablero).indicaciones);
    }

    expect(textos.filter((t) => /\baccess\b/i.test(t))).toEqual([]);
    const tutea =
      /(^|[^\p{L}])(tu|tus|te|puedes|quieres|encuentras|pulsa|elige|combina|utiliza|selecciona|accede)(?![\p{L}])/iu;
    expect(textos.filter((t) => tutea.test(t))).toEqual([]);
  });

  it.each(["administrador", "calidad", "tecnico"] as const)(
    "la guía general es la primera de la ayuda y sale en el inicio para %s",
    (rol) => {
      expect(buscarArticulosAyuda(ARTICULOS_CONDOR, "", { rol })[0]?.id).toBe("guia-general");
      expect(articulosContextuales(ARTICULOS_CONDOR, "/", rol).map((a) => a.id)).toEqual([
        "primeros-pasos-inicio",
        "guia-general",
        "perfiles-y-acceso",
      ]);
      for (const consulta of ["manual", "formalizacion", "tipos de solicitud"]) {
        const ids = buscarArticulosAyuda(ARTICULOS_CONDOR, consulta, { rol }).map((a) => a.id);
        expect(ids, consulta).toContain("guia-general");
      }
    },
  );

  it("la guía general explica los cuatro tipos y los estados en su orden", () => {
    const parrafos = ARTICULOS_CONDOR.find((a) => a.id === "guia-general")?.contenido ?? [];
    for (const tipo of Object.values(NOMBRE_TIPO)) {
      expect(parrafos.join("\n")).toContain(`«${tipo}»`);
    }
    const estados = parrafos.flatMap((t) => /^\d\. «([^»]+)»/.exec(t)?.[1] ?? []);
    expect(estados).toEqual([
      "PREREGISTRO",
      "REGISTRO",
      "DESARROLLO TÉCNICO",
      "MODIFICACIÓN",
      "VALIDACIÓN",
      "REVISIÓN",
      "FORMALIZACIÓN",
      "APROBADA",
    ]);
    expect(parrafos.some((t) => t.startsWith("«Rechazado»"))).toBe(true);
  });

  it("la guía general remite a artículos que existen y que ven todos los perfiles", () => {
    const remite = ARTICULOS_CONDOR.find((a) => a.id === "guia-general")?.contenido.at(-1) ?? "";
    const nombrados = [...remite.matchAll(/«([^»]+)»/g)].map((m) => m[1]);
    expect(nombrados).toHaveLength(5);
    const paraTodos = ARTICULOS_CONDOR.filter((a) => !a.roles).map((a) => a.titulo);
    expect(paraTodos).toEqual(expect.arrayContaining(nombrados));
  });

  it("permite localizar artículos por palabras clave", () => {
    const porPerfiles = buscarArticulosAyuda(ARTICULOS_CONDOR, "perfiles", {
      rol: "tecnico",
    }).map((a) => a.id);
    expect(porPerfiles).toContain("perfiles-y-acceso");

    const porAtajo = buscarArticulosAyuda(ARTICULOS_CONDOR, "atajo", {
      rol: "administrador",
    }).map((a) => a.id);
    expect(porAtajo).toContain("referencia-centro-ayuda");
  });

  it("declara capturas web válidas bajo ayuda-capturas/*.webp", () => {
    const conCapturas = ARTICULOS_CONDOR.filter((a) => a.capturas && a.capturas.length > 0);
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
    expect(soporteCondor(true).enlacePropuestas).toEqual({
      destino: "/desarrollo/tareas/condor",
      texto: "Abrir el tablero de mejoras y propuestas",
    });
    expect(soporteCondor(false).enlacePropuestas).toBeUndefined();
  });

  it("etiquetaPantallaCondor devuelve nombres legibles para las rutas", () => {
    expect(etiquetaPantallaCondor("/")).toBe("Inicio");
    expect(etiquetaPantallaCondor("/solicitudes")).toBe("Solicitudes");
    expect(etiquetaPantallaCondor("/solicitudes/1001")).toBe("Ficha de la solicitud");
    expect(etiquetaPantallaCondor("/peticiones")).toBe("Peticiones de sub-suministradores");
    expect(etiquetaPantallaCondor("/peticiones/1")).toBe("Ficha de la petición");
    expect(etiquetaPantallaCondor("/expedientes")).toBe("Expedientes");
    expect(etiquetaPantallaCondor("/expedientes/412")).toBe("Ficha del expediente");
    expect(etiquetaPantallaCondor("/registros/cambios")).toBe("Registro de cambios");
    expect(etiquetaPantallaCondor("/registros/errores")).toBe("Registro de errores");
    expect(etiquetaPantallaCondor("/ayuda")).toBe("Centro de Ayuda");
    expect(etiquetaPantallaCondor("/otra")).toBe("Condor");
  });
});
