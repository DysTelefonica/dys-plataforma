import { articulosContextuales, buscarArticulosAyuda } from "@dys/ui/ayuda";
import { describe, expect, it } from "vitest";
import codigoApp from "../App.tsx?raw";
import {
  ARTICULOS_EXPEDIENTES,
  etiquetaPantallaExpedientes,
  NOVEDADES_EXPEDIENTES,
  type RolExpedientes,
  rolDeAyuda,
  soporteExpedientes,
} from "./catalogo";

/** Las rutas de `App.tsx`, tal como las declara: `path="…"` en cada `<Route>`; `*` es el inicio y `/ayuda` es la propia ayuda. */
function rutasDeApp(codigo: string): string[] {
  const rutas = [...codigo.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1] ?? "");
  return rutas.filter((r) => r !== "/ayuda").map((r) => (r === "*" ? "/" : r));
}

const RUTAS = rutasDeApp(codigoApp);
const RUTAS_SOLO_TRAMITADOR = new Set([
  "/expedientes/nuevo",
  "/entidades",
  "/entidades/:clave",
  "/e2e",
]);
const RUTAS_SOLO_ADMIN = new Set(["/catalogo/resultados", "/admin/personas"]);
const ROLES: RolExpedientes[] = [
  "consulta",
  "tramitacion",
  "responsable",
  "consulta-administrador",
  "administrador",
];

function puedeAbrirRuta(rol: RolExpedientes, ruta: string): boolean {
  if (RUTAS_SOLO_TRAMITADOR.has(ruta)) {
    return rol === "tramitacion" || rol === "responsable" || rol === "administrador";
  }
  if (RUTAS_SOLO_ADMIN.has(ruta)) {
    return rol === "consulta-administrador" || rol === "administrador";
  }
  return true;
}

/** Todo el texto que lee una persona en un artículo. */
const textosDe = (articulos: typeof ARTICULOS_EXPEDIENTES) =>
  articulos.flatMap((a) => [
    a.id,
    a.titulo,
    a.resumen,
    ...(a.palabrasClave ?? []),
    ...(a.pasos ?? []),
    ...a.contenido,
    ...(a.capturas ?? []).flatMap((c) => [c.src, c.alt, c.pie]),
  ]);

describe("catálogo de ayuda de Expedientes", () => {
  it("lee todas las rutas de App.tsx", () => {
    expect(RUTAS.sort()).toEqual(
      [
        "/",
        "/admin/personas",
        "/bandeja",
        "/catalogo",
        "/catalogo/resultados",
        "/e2e",
        "/entidades",
        "/entidades/:clave",
        "/expedientes",
        "/expedientes/:id",
        "/expedientes/nuevo",
        "/expedientes/tecnico",
        "/pantallas/:clave",
        "/tareas/:tipo/informe",
      ].sort(),
    );
  });

  it("todos los artículos tienen identificador único y contenido no vacío", () => {
    const ids = ARTICULOS_EXPEDIENTES.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const articulo of ARTICULOS_EXPEDIENTES) {
      expect(articulo.titulo.trim().length, articulo.id).toBeGreaterThan(0);
      expect(articulo.resumen.trim().length, articulo.id).toBeGreaterThan(0);
      expect(articulo.contenido.length, articulo.id).toBeGreaterThan(0);
      for (const texto of [...articulo.contenido, ...(articulo.pasos ?? [])]) {
        expect(texto.trim().length, articulo.id).toBeGreaterThan(0);
      }
    }
  });

  it("tiene primeros pasos, perfiles y permisos, y un artículo por pantalla", () => {
    const ids = ARTICULOS_EXPEDIENTES.map((a) => a.id);
    expect(ARTICULOS_EXPEDIENTES.some((a) => a.categoria === "primeros-pasos")).toBe(true);
    for (const id of [
      "primeros-pasos",
      "perfiles-y-permisos",
      "bandeja-expedientes",
      "informe-tarea",
      "busqueda-expedientes",
      "busqueda-simplificada",
      "alta-expediente",
      "ficha-expediente",
      "entidades-catalogos",
      "gestor-e2e",
      "catalogo-funciones",
      "resultados-catalogo",
      "personas-ver-como",
      "pendientes",
    ]) {
      expect(ids, id).toContain(id);
    }
  });

  it.each(ROLES)(
    "%s ve ayuda en cada pantalla que puede abrir y ningún artículo restringido en las demás",
    (rol) => {
      for (const ruta of RUTAS) {
        const visibles = articulosContextuales(ARTICULOS_EXPEDIENTES, ruta, rol);
        if (puedeAbrirRuta(rol, ruta)) {
          expect(visibles.length, `sin artículos en ${ruta} para ${rol}`).toBeGreaterThan(0);
        } else {
          const propios = visibles.filter((a) => a.rutas?.includes(ruta));
          expect(propios, `artículo indebido en ${ruta} para ${rol}`).toEqual([]);
        }
      }
    },
  );

  it("Consulta no ve artículos de tramitación ni de administración al buscar", () => {
    const suyos = buscarArticulosAyuda(ARTICULOS_EXPEDIENTES, "", { rol: "consulta" });
    const ids = suyos.map((a) => a.id);
    expect(ids.length).toBeGreaterThan(0);
    for (const prohibido of [
      "alta-expediente",
      "entidades-catalogos",
      "gestor-e2e",
      "resultados-catalogo",
      "personas-ver-como",
    ]) {
      expect(ids).not.toContain(prohibido);
    }
  });

  it("Tramitación ve artículos de tramitación pero no de administración", () => {
    const suyos = buscarArticulosAyuda(ARTICULOS_EXPEDIENTES, "", { rol: "tramitacion" });
    const ids = suyos.map((a) => a.id);
    for (const permitido of ["alta-expediente", "entidades-catalogos", "gestor-e2e"]) {
      expect(ids).toContain(permitido);
    }
    for (const prohibido of ["resultados-catalogo", "personas-ver-como"]) {
      expect(ids).not.toContain(prohibido);
    }
  });

  it("el rol de la ayuda sale del perfil y de esAdmin de la persona vista", () => {
    expect(rolDeAyuda({ perfil: "Consulta", esAdmin: false })).toBe("consulta");
    expect(rolDeAyuda({ perfil: "Tramitación", esAdmin: false })).toBe("tramitacion");
    expect(rolDeAyuda({ perfil: "Responsable", esAdmin: false })).toBe("responsable");
    expect(rolDeAyuda({ perfil: "Consulta", esAdmin: true })).toBe("consulta-administrador");
    expect(rolDeAyuda({ perfil: "Tramitación", esAdmin: true })).toBe("administrador");
    expect(rolDeAyuda({ perfil: "Responsable", esAdmin: true })).toBe("administrador");
  });

  it("la búsqueda no distingue tildes ni mayúsculas", () => {
    for (const consulta of ["busqueda", "BÚSQUEDA", "Búsqueda"]) {
      const ids = buscarArticulosAyuda(ARTICULOS_EXPEDIENTES, consulta, { rol: "consulta" }).map(
        (a) => a.id,
      );
      expect(ids, consulta).toContain("busqueda-expedientes");
    }
    const ids = buscarArticulosAyuda(ARTICULOS_EXPEDIENTES, "catalogos", {
      rol: "tramitacion",
    }).map((a) => a.id);
    expect(ids).toContain("entidades-catalogos");
  });

  it("trata de usted y no menciona Access ni versiones anteriores", () => {
    const textos = textosDe(ARTICULOS_EXPEDIENTES);
    for (const novedad of NOVEDADES_EXPEDIENTES) textos.push(novedad.titulo, novedad.resumen);
    for (const tablero of [true, false]) {
      const soporte = soporteExpedientes(tablero);
      textos.push(soporte.canal, soporte.indicaciones);
    }
    expect(textos.filter((t) => /access|versi[oó]n anterior|equivale/i.test(t))).toEqual([]);
    const tutea =
      /(^|[^\p{L}])(tu|tus|te|puedes|quieres|encuentras|pulsa|tienes|estás|haz)(?![\p{L}])/iu;
    expect(textos.filter((t) => tutea.test(t.replace(/«[^»]*»/g, "")))).toEqual([]);
  });

  it("no lleva direcciones, correos reales ni números de incidencia", () => {
    const textos = textosDe(ARTICULOS_EXPEDIENTES);
    expect(textos.filter((t) => /@|https?:|www\.|#\d|\.invalid|\.test\b/i.test(t))).toEqual([]);
  });

  it("el soporte enlaza con el tablero de Expedientes solo cuando está activo", () => {
    expect(soporteExpedientes(true).enlacePropuestas?.destino).toBe(
      "/desarrollo/tareas/expedientes",
    );
    expect(soporteExpedientes(false).enlacePropuestas).toBeUndefined();
    expect(soporteExpedientes(false).indicaciones.length).toBeGreaterThan(0);
  });

  it("etiquetaPantallaExpedientes da nombres legibles para cada ruta", () => {
    expect(etiquetaPantallaExpedientes("/")).toBe("Panel de Expedientes");
    expect(etiquetaPantallaExpedientes("/bandeja")).toBe("Bandeja de expedientes");
    expect(etiquetaPantallaExpedientes("/tareas/1/informe")).toBe("Informe de la tarea");
    expect(etiquetaPantallaExpedientes("/expedientes")).toBe("Búsqueda de expedientes");
    expect(etiquetaPantallaExpedientes("/expedientes/tecnico")).toBe("Búsqueda Simplificada");
    expect(etiquetaPantallaExpedientes("/expedientes/nuevo")).toBe("Alta de expediente");
    expect(etiquetaPantallaExpedientes("/expedientes/42")).toBe("Ficha del expediente");
    expect(etiquetaPantallaExpedientes("/entidades")).toBe("Entidades");
    expect(etiquetaPantallaExpedientes("/entidades/empresas")).toBe("Entidades");
    expect(etiquetaPantallaExpedientes("/e2e")).toBe("Gestor E2E");
    expect(etiquetaPantallaExpedientes("/catalogo")).toBe("Catálogo de funciones");
    expect(etiquetaPantallaExpedientes("/catalogo/resultados")).toBe("Resultados del catálogo");
    expect(etiquetaPantallaExpedientes("/admin/personas")).toBe("Personas");
    expect(etiquetaPantallaExpedientes("/ayuda")).toBe("Centro de Ayuda");
    expect(etiquetaPantallaExpedientes("/no-existe")).toBe("Expedientes");
  });
});
