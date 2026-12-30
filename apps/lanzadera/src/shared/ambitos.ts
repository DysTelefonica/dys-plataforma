/*
 * El catálogo de ámbitos de los tokens personales: una sola lista, la que usan el servidor y la pantalla.
 * Un ámbito es `aplicacion.parte:nivel`, y `cambiar` incluye `leer`. Una parte puede tener un solo nivel.
 */

export type Nivel = "leer" | "cambiar";

export type ParteAmbito = {
  clave: string;
  nombre: string;
  /** Los niveles que tiene la parte, de menor a mayor. */
  niveles: readonly Nivel[];
  /** Solo la dice el servidor: la instalación puede apagar partes concretas. Sin decir, sigue a la aplicación. */
  disponible?: boolean;
};

export type AplicacionAmbito = {
  clave: string;
  nombre: string;
  /** Qué permite el nivel «Leer» de la aplicación entera. */
  leer: string;
  /** Qué permite el nivel «Leer y cambiar» de la aplicación entera. */
  cambiar: string;
  /** Todavía no hay nada que lo admita: sale apagado, con «Todavía no», y no se puede elegir. */
  disponible: boolean;
  /** Solo se ofrece a quien administra a todas las personas. */
  soloAdministracion: boolean;
  partes: readonly ParteAmbito[];
};

const AMBOS: readonly Nivel[] = ["leer", "cambiar"];

export const AMBITOS: readonly AplicacionAmbito[] = [
  {
    clave: "tablero",
    nombre: "Tablero de mejoras",
    leer: "Ver tareas, fichas e historial",
    cambiar:
      "Crear y cambiar tareas, vincular issues y PR de GitHub y aprobar o rechazar propuestas",
    disponible: true,
    soloAdministracion: false,
    partes: [
      { clave: "tareas", nombre: "Tareas", niveles: AMBOS },
      { clave: "vinculos", nombre: "Issues y PR de GitHub", niveles: AMBOS },
      { clave: "aprobar", nombre: "Aprobar y rechazar", niveles: ["cambiar"] },
      { clave: "catalogo", nombre: "Catálogo de funciones", niveles: AMBOS },
      { clave: "informes", nombre: "Informes", niveles: ["leer"] },
    ],
  },
  {
    clave: "expedientes",
    nombre: "Expedientes",
    leer: "Buscar y ver expedientes",
    cambiar: "Modificar expedientes",
    disponible: true,
    soloAdministracion: false,
    partes: [
      { clave: "expedientes", nombre: "Fichas de expediente", niveles: ["leer"] },
      { clave: "suministradores", nombre: "Suministradores", niveles: ["leer"] },
      { clave: "documentos", nombre: "Documentos", niveles: ["leer"] },
      { clave: "tareas", nombre: "Tareas pendientes", niveles: ["leer"] },
    ],
  },
  {
    clave: "nc",
    nombre: "No Conformidades",
    leer: "Buscar y ver no conformidades y auditorías",
    cambiar: "Registrarlas y modificarlas",
    disponible: false,
    soloAdministracion: false,
    partes: [
      { clave: "no-conformidades", nombre: "No conformidades", niveles: AMBOS },
      { clave: "auditorias", nombre: "Auditorías", niveles: AMBOS },
      { clave: "acciones", nombre: "Acciones", niveles: AMBOS },
      { clave: "informes", nombre: "Informes", niveles: AMBOS },
    ],
  },
  {
    clave: "personas",
    nombre: "Personas",
    leer: "Ver las fichas de las personas",
    cambiar: "Registrar, modificar y desactivar personas",
    disponible: true,
    soloAdministracion: true,
    partes: [
      { clave: "datos", nombre: "Datos de la persona", niveles: AMBOS },
      { clave: "registro", nombre: "Registro y desactivación", niveles: AMBOS },
    ],
  },
  {
    clave: "permisos",
    nombre: "Permisos",
    leer: "Ver qué permisos tiene cada persona",
    cambiar: "Dar y quitar permisos",
    disponible: true,
    soloAdministracion: true,
    partes: [
      { clave: "aplicaciones", nombre: "Permisos por aplicación", niveles: AMBOS },
      { clave: "administracion-global", nombre: "Administración global", niveles: AMBOS },
    ],
  },
];

/** ¿Se puede elegir esta parte? Hace falta que la aplicación lo esté y que la instalación no la haya apagado. */
export const parteDisponible = (
  aplicacion: { disponible: boolean },
  parte: { disponible?: boolean },
) => aplicacion.disponible && parte.disponible !== false;

export const ambitoDe = (aplicacion: string, parte: string, nivel: Nivel): string =>
  `${aplicacion}.${parte}:${nivel}`;

/** Todos los ámbitos que ofrecen estas aplicaciones, en el orden del catálogo; con `soloDisponibles`, los que se pueden dar. */
export const ambitosDe = (
  aplicaciones: readonly AplicacionAmbito[],
  soloDisponibles = false,
): string[] =>
  aplicaciones.flatMap((a) =>
    a.partes
      .filter((p) => !soloDisponibles || parteDisponible(a, p))
      .flatMap((p) => p.niveles.map((n) => ambitoDe(a.clave, p.clave, n))),
  );
