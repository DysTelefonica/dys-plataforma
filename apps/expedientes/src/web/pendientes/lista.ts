/** What the Access does and the web does not yet (`paridad.json`), each one where a person would look for it. */

import type { Me } from "../../shared/auth.js";
import { esTramitador } from "../../shared/perfil.js";

/** The roles of the painted screens: who administers the application in the Access, and the others. */
export type Rol = "administrador" | "tecnico";

export const rolDe = (me: Pick<Me, "perfil">): Rol =>
  esTramitador(me.perfil) ? "administrador" : "tecnico";

export type Lugar =
  /** Foot of the side menu. */
  | "menu"
  | "inicio"
  | "busqueda"
  | "busqueda-tecnica"
  /** Next to the list of catalogues, which only opens for who administers. */
  | "entidades"
  /** Header of a record. */
  | "ficha"
  /** Tab «General» of a record, while it is read. */
  | "ficha-general"
  /** Tab of the companies of a record, for who cannot change them. */
  | "ficha-empresas";

export type Pendiente = {
  /** Unique, as one capability shows as several actions. */
  clave: string;
  con: readonly string[];
  nombre: string;
  lugar: Lugar;
  /** When omitted, every role. */
  roles?: readonly Rol[];
  /** A condition that the screen cannot check, in words. */
  condicion?: string;
};

export type Contexto = { lugar: Lugar; rol: Rol };

export const PENDIENTES: readonly Pendiente[] = [
  { clave: "version", con: ["EXP-009"], nombre: "Versión de la aplicación", lugar: "menu" },
  {
    clave: "tarea-estado-desconocido",
    con: ["EXP-055"],
    nombre: "Lista de expedientes con estado desconocido",
    lugar: "inicio",
  },
  {
    clave: "perfil-calidad",
    con: ["EXP-181"],
    nombre: "Consulta de Entidades con el perfil de Calidad",
    lugar: "inicio",
  },
  {
    clave: "marca-de-cambios",
    con: ["EXP-186"],
    nombre: "Columna «Cambio» en las listas",
    lugar: "busqueda",
    condicion: "Cambios pendientes de enviar a E2E",
  },
  {
    clave: "busqueda-completa",
    con: ["EXP-042"],
    nombre: "Búsqueda completa en solo lectura",
    lugar: "busqueda-tecnica",
  },
  {
    clave: "usuarios-registrados",
    con: ["EXP-162"],
    nombre: "Usuarios registrados",
    lugar: "entidades",
    roles: ["administrador"],
  },
  {
    clave: "usuario-alta",
    con: ["EXP-164"],
    nombre: "Alta de usuario registrado",
    lugar: "entidades",
    roles: ["administrador"],
  },
  {
    clave: "ultimo-cambio",
    con: ["EXP-076"],
    nombre: "Quién cambió el expediente por última vez y cuándo",
    lugar: "ficha",
  },
  {
    clave: "ordinal-e2e",
    con: ["EXP-215"],
    nombre: "N.º de orden E2E",
    lugar: "ficha-general",
    condicion: "Solo si está enlazado con E2E",
  },
  {
    clave: "empresas-lista",
    con: ["EXP-108"],
    nombre: "Lista «Nuestras Empresas»",
    lugar: "ficha-empresas",
  },
];

/** The pending actions of a place that a role sees. */
export const pendientesDe = ({ lugar, rol }: Contexto): readonly Pendiente[] =>
  PENDIENTES.filter((p) => p.lugar === lugar && (!p.roles || p.roles.includes(rol)));
