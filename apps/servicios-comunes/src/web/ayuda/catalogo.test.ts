import {
  articulosContextuales,
  buscarArticulosAyuda,
  coincideRutaAyuda,
  filtrarPorRol,
} from "@dys/ui/ayuda";
import { describe, expect, it } from "vitest";
import type { Me } from "../../shared/me";
import { COLUMNAS, type Columna, ETIQUETA_COLUMNA } from "../../shared/tablero";
import { type Capacidades, capacidades, explicarSoltar } from "../permisos";
import rutasFuente from "../rutas.ts?raw";
import {
  ARTICULOS_DESARROLLO,
  etiquetaPantallaDesarrollo,
  NOVEDADES_DESARROLLO,
  type RolDesarrollo,
  soporteDesarrollo,
} from "./catalogo";

const ROLES: readonly RolDesarrollo[] = ["admin", "tramitador", "ninguno"];

/** Lo que ve cada perfil, como el panel de la cabecera: lo suyo, y los primeros pasos si no hay nada. */
const visibles = (rol: RolDesarrollo) => filtrarPorRol(ARTICULOS_DESARROLLO, rol).map((a) => a.id);

const ADMINISTRACION = [
  "planificar-y-fechas",
  "quien-pide-y-resuelve",
  "enlazar-issues-y-pr",
  "mover-una-tarjeta",
  "mover-libre-administracion",
  "descartar",
  "retirar-pantallazo",
  "resultados-catalogo",
];
const TABLERO = [
  "tablero-y-columnas",
  "buscar-tareas",
  "crear-propuesta",
  "anadir-pantallazos",
  "editar-propuesta",
  "probar-tarea",
  "rondas",
  "comentarios-e-historial",
];
const DE_TODOS = [
  "primeros-pasos",
  "perfiles-y-permisos",
  "suplantacion",
  "usar-la-ayuda",
  "catalogo-responder",
  "catalogo-terminar",
];

/** Las direcciones de la web, sacadas del propio fichero que las declara y no de una lista escrita aquí. */
const RUTAS_DEL_CODIGO = [
  ...(/export const RUTAS = \[([^\]]*)\]/.exec(rutasFuente)?.[1] ?? "").matchAll(/"(\/[^"]*)"/g),
].map((m) => m[1] as string);

/** Todo el código de las pantallas, de los tipos compartidos y de lo común de la interfaz, menos la propia ayuda. */
const CODIGO = Object.values(
  import.meta.glob<string>(
    [
      "../**/*.{ts,tsx}",
      "../../shared/*.ts",
      "../../../../../paquetes/ui/src/*.{ts,tsx}",
      "!**/*.test.*",
      "!../ayuda/**",
    ],
    { query: "?raw", import: "default", eager: true },
  ),
).join("\n");

/** Todo el texto de la ayuda, para las pruebas de redacción. */
function textos(): string[] {
  const lista: string[] = [];
  for (const a of ARTICULOS_DESARROLLO) {
    lista.push(
      a.id,
      a.titulo,
      a.resumen,
      ...(a.palabrasClave ?? []),
      ...(a.pasos ?? []),
      ...a.contenido,
      ...(a.capturas ?? []).flatMap((c) => [c.src, c.alt, c.pie]),
    );
  }
  for (const n of NOVEDADES_DESARROLLO) lista.push(n.titulo, n.resumen);
  return lista;
}

const persona = (cambios: Partial<Me>): Me => ({
  id: "101",
  name: "Persona Prueba01",
  adminGeneral: false,
  permisosPorAplicacion: {},
  datosReales: false,
  aplicaciones: [],
  ...cambios,
});
const APP = (clave: string) => ({ clave, nombre: clave, repositorio: "ejemplo/app" });

describe("catálogo de ayuda de Desarrollo", () => {
  it("todos los artículos tienen identificadores únicos y textos no vacíos ni repetidos", () => {
    const ids = ARTICULOS_DESARROLLO.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of ARTICULOS_DESARROLLO) {
      expect(a.titulo.trim().length, a.id).toBeGreaterThan(0);
      expect(a.resumen.trim().length, a.id).toBeGreaterThan(0);
      expect(a.contenido.length, a.id).toBeGreaterThan(0);
      // Los textos son las claves de su lista en pantalla.
      const cuerpo = [...(a.pasos ?? []), ...a.contenido];
      expect(new Set(cuerpo).size, a.id).toBe(cuerpo.length);
      for (const t of cuerpo) expect(t.trim().length, a.id).toBeGreaterThan(0);
    }
  });

  it("cada categoría obligatoria tiene artículos", () => {
    const categorias = new Set(ARTICULOS_DESARROLLO.map((a) => a.categoria));
    expect([...categorias].sort()).toEqual([
      "como-hacer",
      "explicacion",
      "primeros-pasos",
      "referencia",
    ]);
  });

  it("todas las rutas del código tienen artículo, y ningún artículo apunta a una ruta que no existe", () => {
    expect(RUTAS_DEL_CODIGO.length).toBeGreaterThan(0);
    for (const ruta of RUTAS_DEL_CODIGO) {
      const ejemplo = ruta.replace(":clave", "licencias");
      expect(
        articulosContextuales(ARTICULOS_DESARROLLO, ejemplo, "admin").length,
        `sin artículo en ${ruta}`,
      ).toBeGreaterThan(0);
    }
    const ajenas = ARTICULOS_DESARROLLO.flatMap((a) =>
      (a.rutas ?? []).filter((r) => !RUTAS_DEL_CODIGO.includes(r)).map((r) => `${a.id}: ${r}`),
    );
    expect(ajenas).toEqual([]);
    for (const a of ARTICULOS_DESARROLLO) expect(a.rutas?.length ?? 0, a.id).toBeGreaterThan(0);
  });

  it("cada perfil ve solo lo suyo", () => {
    expect(visibles("admin").sort()).toEqual([...ADMINISTRACION, ...TABLERO, ...DE_TODOS].sort());
    expect(visibles("tramitador").sort()).toEqual([...TABLERO, ...DE_TODOS].sort());
    expect(visibles("ninguno").sort()).toEqual([...DE_TODOS].sort());
  });

  it("en cada ruta, cada perfil tiene algo que leer: lo de su pantalla o los primeros pasos", () => {
    for (const rol of ROLES) {
      const primeros = filtrarPorRol(ARTICULOS_DESARROLLO, rol).filter(
        (a) => a.categoria === "primeros-pasos",
      );
      expect(primeros.length, rol).toBeGreaterThan(0);
      for (const ruta of RUTAS_DEL_CODIGO) {
        const aqui = articulosContextuales(ARTICULOS_DESARROLLO, ruta.replace(":clave", "x"), rol);
        expect(aqui.length + primeros.length, `${rol} en ${ruta}`).toBeGreaterThan(0);
      }
    }
  });

  it("quien tramita no ve en ninguna pantalla los artículos de administración", () => {
    for (const ruta of RUTAS_DEL_CODIGO) {
      const ids = articulosContextuales(
        ARTICULOS_DESARROLLO,
        ruta.replace(":clave", "x"),
        "tramitador",
      ).map((a) => a.id);
      expect(
        ids.filter((id) => ADMINISTRACION.includes(id)),
        ruta,
      ).toEqual([]);
    }
    const buscados = buscarArticulosAyuda(ARTICULOS_DESARROLLO, "mover", { rol: "tramitador" });
    expect(buscados.filter((a) => ADMINISTRACION.includes(a.id))).toEqual([]);
  });

  it("trata de usted, no menciona Access ni versiones anteriores y no lleva direcciones ni correos", () => {
    const todo = [...textos(), ...ROLES.flatMap((r) => rolesDeSoporte(r))];
    expect(todo.filter((t) => /access/i.test(t))).toEqual([]);
    expect(todo.filter((t) => /versi[oó]n(es)? anterior(es)?|legacy/i.test(t))).toEqual([]);
    const tutea =
      /(^|[^\p{L}])(tu|tus|te|puedes|quieres|encuentras|pulsa|elige|combina|utiliza|selecciona|accede|haz)(?![\p{L}])/iu;
    expect(todo.filter((t) => tutea.test(t))).toEqual([]);
    const interno =
      /https?:\/\/|www\.|@|localhost|\b\d{1,3}(\.\d{1,3}){3}\b|\.(com|es|net|local|internal)\b/i;
    expect(todo.filter((t) => interno.test(t))).toEqual([]);
    expect(todo.filter((t) => /Persona Prueba|prueba\d|\buat\b|cert-/i.test(t))).toEqual([]);
  });

  it("cada nombre entre «» sale de la pantalla: está escrito en el código de la web", () => {
    const citados = new Set(
      textos().flatMap((t) => [...t.matchAll(/«([^»]+)»/g)].map((m) => m[1] as string)),
    );
    expect(citados.size).toBeGreaterThan(40);
    // Sin mirar mayúsculas: una etiqueta como «Aprobada por administración, sin ficha» se escribe en minúscula en el código.
    const minusculas = CODIGO.toLowerCase();
    expect([...citados].filter((c) => !minusculas.includes(c.toLowerCase()))).toEqual([]);
  });

  describe("mover y descartar dicen lo que el tablero permite", () => {
    const admin = (mode?: "actuar") =>
      capacidades(
        persona({ adminGeneral: true, ...(mode && { impersonation: { actor: "A", mode } }) }),
      );
    const texto = (id: string) =>
      ARTICULOS_DESARROLLO.find((a) => a.id === id)?.contenido.join("\n") ?? "";
    const destinos = (c: Capacidades, de: Columna) =>
      COLUMNAS.filter(
        (a) => explicarSoltar(c, { aplicacionActiva: true, columna: de }, a).permitido,
      );

    it("en nombre propio, a cualquier otra columna", () => {
      for (const de of COLUMNAS) {
        expect(destinos(admin(), de), de).toEqual(COLUMNAS.filter((a) => a !== de));
      }
      expect(texto("mover-una-tarjeta")).toContain(
        "En nombre propio puede llevarla también a cualquier otra columna",
      );
      expect(texto("descartar")).toContain(
        "En nombre propio puede descartar una tarea de cualquier otra columna",
      );
    });

    it("al actuar como otra persona, solo los pasos normales que enumera el artículo", () => {
      const frase = /Los pasos normales son: ([^.]*)\./.exec(texto("mover-una-tarjeta"))?.[1] ?? "";
      const escritos = frase.split(";").flatMap((paso) => {
        const [de, ...a] = [...paso.matchAll(/«([^»]+)»/g)].map((m) => m[1]);
        return a.map((destino) => `${de} > ${destino}`);
      });
      const reales = COLUMNAS.flatMap((de) =>
        destinos(admin("actuar"), de).map(
          (a) => `${ETIQUETA_COLUMNA[de]} > ${ETIQUETA_COLUMNA[a]}`,
        ),
      );
      expect(escritos.sort()).toEqual(reales.sort());
      expect(texto("mover-una-tarjeta")).toContain(
        "Si actúa como otra persona, solo valen los pasos normales.",
      );
      expect(COLUMNAS.filter((de) => destinos(admin("actuar"), de).includes("descartada"))).toEqual(
        ["backlog"],
      );
      expect(texto("descartar")).toContain(
        "Si actúa como otra persona, solo se descarta desde «Propuestas»",
      );
    });
  });

  it("la búsqueda no distingue tildes ni mayúsculas", () => {
    const ids = (q: string) =>
      buscarArticulosAyuda(ARTICULOS_DESARROLLO, q, { rol: "admin" }).map((a) => a.id);
    expect(ids("catalogo")).toContain("catalogo-responder");
    expect(ids("CATÁLOGO")).toContain("catalogo-responder");
    expect(ids("planificacion")).toContain("planificar-y-fechas");
    expect(ids("pantallazo")).toContain("retirar-pantallazo");
  });

  it("la ayuda de una pantalla no sale en otra", () => {
    const aqui = (ruta: string, rol: RolDesarrollo) =>
      articulosContextuales(ARTICULOS_DESARROLLO, ruta, rol).map((a) => a.id);
    expect(aqui("/catalogo/inventario", "ninguno")).toContain("catalogo-responder");
    expect(aqui("/catalogo/inventario", "admin")).not.toContain("mover-una-tarjeta");
    expect(aqui("/catalogo/inventario/resultados", "admin")).toContain("resultados-catalogo");
    expect(aqui("/catalogo/inventario", "admin")).not.toContain("resultados-catalogo");
    expect(aqui("/tareas/licencias", "admin")).toContain("mover-una-tarjeta");
    expect(coincideRutaAyuda("/tareas/:clave", "/tareas/licencias")).toBe(true);
  });

  it("las novedades llevan una fecha válida del 28 de diciembre de 2026 y solo lo que ya existe", () => {
    expect(NOVEDADES_DESARROLLO.length).toBeGreaterThan(0);
    for (const n of NOVEDADES_DESARROLLO) {
      expect(n.fecha).toBe("2026-12-28");
      expect(n.titulo.trim().length).toBeGreaterThan(0);
      expect(n.resumen.trim().length).toBeGreaterThan(0);
    }
  });

  it("el soporte enlaza con el tablero de esta aplicación solo si está configurada, y si no, con la portada", () => {
    const propia = persona({ adminGeneral: true, aplicaciones: [APP("servicios-comunes")] });
    expect(soporteDesarrollo(propia, "servicios-comunes", "/desarrollo/").enlacePropuestas).toEqual(
      {
        destino: "/desarrollo/tareas/servicios-comunes",
        texto: "Abrir el tablero de mejoras y propuestas",
      },
    );
    const sinPropia = persona({ adminGeneral: true, aplicaciones: [APP("licencias")] });
    expect(
      soporteDesarrollo(sinPropia, "servicios-comunes", "/desarrollo/").enlacePropuestas,
    ).toEqual({ destino: "/desarrollo/", texto: "Abrir el tablero de mejoras y propuestas" });
    const tramita = persona({ aplicaciones: [APP("licencias")] });
    expect(
      soporteDesarrollo(tramita, "servicios-comunes", "/desarrollo/").enlacePropuestas?.destino,
    ).toBe("/desarrollo/");
    // Sin acceso al tablero no hay a dónde llevarle: se dice a quién pedirlo.
    const sinAcceso = soporteDesarrollo(persona({}), "servicios-comunes", "/desarrollo/");
    expect(sinAcceso.enlacePropuestas).toBeUndefined();
    expect(sinAcceso.indicaciones).toContain("Pídalo");
  });

  it("etiquetaPantallaDesarrollo da nombres legibles a las rutas conocidas", () => {
    expect(etiquetaPantallaDesarrollo("/")).toBe("Tareas de desarrollo");
    expect(etiquetaPantallaDesarrollo("/tareas/licencias")).toBe("Tareas de desarrollo");
    expect(etiquetaPantallaDesarrollo("/catalogo")).toBe("Catálogo de funciones");
    expect(etiquetaPantallaDesarrollo("/catalogo/inventario/resultados")).toBe(
      "Resultados del catálogo",
    );
    expect(etiquetaPantallaDesarrollo("/ayuda")).toBe("Centro de Ayuda");
    for (const ruta of RUTAS_DEL_CODIGO) {
      expect(etiquetaPantallaDesarrollo(ruta.replace(":clave", "x")), ruta).not.toBe("Desarrollo");
    }
  });
});

function rolesDeSoporte(rol: RolDesarrollo): string[] {
  const yo =
    rol === "admin"
      ? persona({ adminGeneral: true })
      : rol === "tramitador"
        ? persona({ aplicaciones: [APP("licencias")] })
        : persona({});
  const s = soporteDesarrollo(yo, "servicios-comunes", "/desarrollo/");
  return [s.canal, s.indicaciones, s.enlacePropuestas?.texto ?? ""];
}
