import { articulosContextuales, buscarArticulosAyuda } from "@dys/ui/ayuda";
import { describe, expect, it } from "vitest";
import codigoApp from "../App.tsx?raw";
import codigoInicio from "../Home.tsx?raw";
import { type Lecturas, totalesReales } from "../resumen";
import {
  ARTICULOS_LANZADERA,
  etiquetaPantallaLanzadera,
  NOVEDADES_LANZADERA,
  type RolLanzadera,
  rolDeAyuda,
  soporteLanzadera,
} from "./catalogo";

/** Las rutas de `App.tsx`, tal como las declara: `path="…"` en cada `<Route>`; `*` es el inicio y `/ayuda` es la propia ayuda. */
function rutasDeApp(codigo: string): string[] {
  const rutas = [...codigo.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1] ?? "");
  return rutas.filter((r) => r !== "/ayuda").map((r) => (r === "*" ? "/" : r));
}

const RUTAS = rutasDeApp(codigoApp);
const RUTAS_DE_ADMINISTRACION = RUTAS.filter((r) => r.startsWith("/admin/"));
const RUTAS_ABIERTAS = RUTAS.filter((r) => !r.startsWith("/admin/"));
const ROLES: RolLanzadera[] = ["persona", "administrador"];

/** Todo el texto que lee una persona en un artículo. */
const textosDe = (articulos: typeof ARTICULOS_LANZADERA) =>
  articulos.flatMap((a) => [
    a.id,
    a.titulo,
    a.resumen,
    ...(a.palabrasClave ?? []),
    ...(a.pasos ?? []),
    ...a.contenido,
    ...(a.capturas ?? []).flatMap((c) => [c.src, c.alt, c.pie]),
  ]);

describe("catálogo de ayuda de la Lanzadera", () => {
  it("lee las rutas de App.tsx: el inicio, el perfil y la administración", () => {
    expect(RUTAS.sort()).toEqual(
      [
        "/",
        "/admin/aplicaciones",
        "/admin/personas",
        "/admin/suplantaciones",
        "/perfil",
        "/tokens",
      ].sort(),
    );
  });

  it("todos los artículos tienen identificador único y contenido no vacío", () => {
    const ids = ARTICULOS_LANZADERA.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const articulo of ARTICULOS_LANZADERA) {
      expect(articulo.titulo.trim().length, articulo.id).toBeGreaterThan(0);
      expect(articulo.resumen.trim().length, articulo.id).toBeGreaterThan(0);
      expect(articulo.contenido.length, articulo.id).toBeGreaterThan(0);
      for (const texto of [...articulo.contenido, ...(articulo.pasos ?? [])]) {
        expect(texto.trim().length, articulo.id).toBeGreaterThan(0);
      }
    }
  });

  it("tiene primeros pasos, perfiles y permisos, y un artículo por pantalla y diálogo", () => {
    const ids = ARTICULOS_LANZADERA.map((a) => a.id);
    expect(ARTICULOS_LANZADERA.some((a) => a.categoria === "primeros-pasos")).toBe(true);
    for (const id of [
      "primeros-pasos",
      "perfiles-y-permisos",
      "iniciar-sesion",
      "olvido-contrasena",
      "elegir-contrasena-enlace",
      "inicio-y-totales",
      "avisos",
      "menu-aplicaciones",
      "mi-perfil",
      "cambiar-contrasena",
      "sesion-caducada",
      "personas-lista",
      "personas-registrar",
      "personas-modificar",
      "personas-permisos",
      "personas-enlace",
      "ver-como",
      "historial-suplantaciones",
      "fichas-aplicaciones",
    ]) {
      expect(ids, id).toContain(id);
    }
  });

  it.each(ROLES)("%s ve ayuda en cada pantalla que puede abrir", (rol) => {
    const rutas = rol === "administrador" ? RUTAS : RUTAS_ABIERTAS;
    for (const ruta of rutas) {
      expect(
        articulosContextuales(ARTICULOS_LANZADERA, ruta, rol).length,
        `sin artículos en ${ruta} para ${rol}`,
      ).toBeGreaterThan(0);
    }
  });

  it("quien no administra no ve ningún artículo de la administración, ni en su pantalla ni al buscar", () => {
    for (const ruta of RUTAS_DE_ADMINISTRACION) {
      expect(
        articulosContextuales(ARTICULOS_LANZADERA, ruta, "persona"),
        `artículo indebido en ${ruta}`,
      ).toEqual([]);
    }
    const suyos = buscarArticulosAyuda(ARTICULOS_LANZADERA, "", { rol: "persona" });
    expect(suyos.length).toBeGreaterThan(0);
    expect(suyos.every((a) => !a.roles || a.roles.includes("persona"))).toBe(true);
    for (const id of ["personas-lista", "ver-como", "historial-suplantaciones"]) {
      expect(suyos.map((a) => a.id)).not.toContain(id);
    }
  });

  it("quien administra ve los artículos de la administración y los de cualquiera", () => {
    const suyos = buscarArticulosAyuda(ARTICULOS_LANZADERA, "", { rol: "administrador" });
    const ids = suyos.map((a) => a.id);
    for (const id of ["personas-lista", "ver-como", "fichas-aplicaciones", "mi-perfil"]) {
      expect(ids).toContain(id);
    }
  });

  it("el rol de la ayuda es el de la persona vista", () => {
    expect(rolDeAyuda({ esAdmin: true })).toBe("administrador");
    expect(rolDeAyuda({ esAdmin: false })).toBe("persona");
  });

  it("la búsqueda no distingue tildes ni mayúsculas", () => {
    for (const consulta of ["contrasena", "CONTRASEÑA", "Contraseña"]) {
      const ids = buscarArticulosAyuda(ARTICULOS_LANZADERA, consulta, { rol: "persona" }).map(
        (a) => a.id,
      );
      expect(ids, consulta).toContain("cambiar-contrasena");
    }
    const ids = buscarArticulosAyuda(ARTICULOS_LANZADERA, "suplantacion", {
      rol: "administrador",
    }).map((a) => a.id);
    expect(ids).toContain("ver-como");
  });

  it("trata de usted y no menciona Access ni versiones anteriores", () => {
    const textos = textosDe(ARTICULOS_LANZADERA);
    for (const novedad of NOVEDADES_LANZADERA) textos.push(novedad.titulo, novedad.resumen);
    textos.push(soporteLanzadera().canal, soporteLanzadera().indicaciones);
    expect(textos.filter((t) => /access|versi[oó]n anterior|equivale/i.test(t))).toEqual([]);
    // Los nombres entre «» son los de la pantalla, que pueden tutear; el resto del texto, no.
    const tutea =
      /(^|[^\p{L}])(tu|tus|te|puedes|quieres|encuentras|pulsa|tienes|estás|haz)(?![\p{L}])/iu;
    expect(textos.filter((t) => tutea.test(t.replace(/«[^»]*»/g, "")))).toEqual([]);
  });

  it("no lleva direcciones, correos reales ni números de incidencia", () => {
    const textos = textosDe(ARTICULOS_LANZADERA);
    expect(textos.filter((t) => /@|https?:|www\.|#\d|\.invalid|\.test\b/i.test(t))).toEqual([]);
  });

  it("los textos entre «» existen tal cual en la aplicación", () => {
    // Los nombres de pantallas, botones y diálogos que más se citan: si la pantalla cambia, esto avisa.
    const citados = new Set(
      textosDe(ARTICULOS_LANZADERA).flatMap((t) => [...t.matchAll(/«([^»]+)»/g)].map((m) => m[1])),
    );
    for (const nombre of [
      "Ver como",
      "Actuar como",
      "Registrar a una persona",
      "Mi perfil",
      "Personas",
      "Fichas de aplicaciones",
      "Historial de suplantaciones",
      "He olvidado mi contraseña",
      "Reintentar",
    ]) {
      expect(citados, nombre).toContain(nombre);
    }
  });

  it("la frase de totales del inicio se explica como se calcula: todas fallidas, una fallida y ninguna real", () => {
    const articulo = ARTICULOS_LANZADERA.find((a) => a.id === "inicio-y-totales");
    const texto = articulo?.contenido?.join(" ") ?? "";
    const fallida = { estado: "error" } as const;
    const leida: Lecturas[string] = {
      estado: "ok",
      datos: { pendientes: 1, urgentes: 0, detalle: "" },
    };

    // Sin ninguna leída no hay totales: la pantalla pone el mensaje si alguna falló, y nada si no había ninguna real.
    expect(totalesReales({ una: fallida, otra: fallida })).toBeUndefined();
    expect(codigoInicio).toContain("No se han podido leer los datos reales.");
    expect(texto).toContain(
      "Si ninguna se ha podido leer, en su lugar aparece «No se han podido leer los datos reales.»",
    );
    expect(totalesReales({})).toBeUndefined();
    expect(texto).toContain("Si usted no tiene ninguna aplicación con datos reales, no hay frase.");

    // «Sin contar» solo aparece cuando otra se ha leído.
    expect(totalesReales({ una: leida, otra: fallida })?.sinContar).toEqual(["otra"]);
    expect(texto).toContain("Si otra sí se ha leído, la frase añade «Sin contar …»");
  });

  it("el soporte no enlaza con un tablero que la Lanzadera no tiene", () => {
    expect(soporteLanzadera().enlacePropuestas).toBeUndefined();
    expect(soporteLanzadera().indicaciones.length).toBeGreaterThan(0);
  });

  it("etiquetaPantallaLanzadera da nombres legibles para cada ruta", () => {
    expect(etiquetaPantallaLanzadera("/")).toBe("Inicio");
    expect(etiquetaPantallaLanzadera("/perfil")).toBe("Mi perfil");
    expect(etiquetaPantallaLanzadera("/admin/personas")).toBe("Personas");
    expect(etiquetaPantallaLanzadera("/admin/aplicaciones")).toBe("Fichas de aplicaciones");
    expect(etiquetaPantallaLanzadera("/admin/suplantaciones")).toBe("Historial de suplantaciones");
    expect(etiquetaPantallaLanzadera("/ayuda")).toBe("Centro de Ayuda");
    expect(etiquetaPantallaLanzadera("/no-existe")).toBe("Lanzadera");
  });
});
