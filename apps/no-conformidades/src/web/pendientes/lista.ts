/**
 * What the Access does and the web does not yet (`paridad.json`), each one where a person would look for it. Every form
 * of the Access has its screen here (`pantallas-access.json`), so these are actions of screens that already exist.
 */

import type { Me } from "../../shared/me.js";

type Rol = Me["rol"];

export type Lugar =
  | "inicio"
  | "ayuda"
  | "seguimiento"
  /** In the fields of a nonconformity, new or being changed. */
  | "formulario-proyecto"
  /** In the window with the risks of its expediente. */
  | "riesgos"
  | "nueva-auditoria";

export type Pendiente = {
  clave: string;
  con: readonly string[];
  nombre: string;
  lugares: readonly Lugar[];
  /** When omitted, whoever sees the screen. */
  roles?: readonly Rol[];
  condicion?: string;
};

const SIN_PULSAR = "Por correo, sin pulsar nada.";

export const PENDIENTES: readonly Pendiente[] = [
  {
    clave: "version",
    con: ["NC-004"],
    nombre: "Ver la versión de la aplicación",
    lugares: ["inicio"],
  },
  {
    clave: "video-ayuda",
    con: ["NC-012"],
    nombre: "Ver el vídeo de ayuda",
    lugares: ["inicio", "ayuda"],
  },
  {
    clave: "elegir-riesgos",
    con: ["NC-062"],
    nombre: "Elegir o quitar riesgos asociados",
    lugares: ["formulario-proyecto", "riesgos"],
  },
  {
    clave: "documentos-en-el-alta",
    con: ["NC-250"],
    nombre: "Adjuntar documentos antes de grabar",
    lugares: ["nueva-auditoria"],
  },
  {
    clave: "aviso-diario",
    con: ["NC-223"],
    nombre: "Aviso diario a cada persona de sus tareas próximas a caducar",
    lugares: ["seguimiento"],
    condicion: SIN_PULSAR,
  },
  {
    clave: "informe-semanal",
    con: ["NC-224"],
    nombre: "Informe semanal a Calidad",
    lugares: ["seguimiento"],
    roles: ["administrador", "calidad"],
    condicion: SIN_PULSAR,
  },
];

/** Without `rol`, on a screen that only Calidad and the administrators open. */
export const pendientesDe = (lugar: Lugar, rol?: Rol): readonly Pendiente[] =>
  PENDIENTES.filter(
    (p) => p.lugares.includes(lugar) && (!p.roles || !rol || p.roles.includes(rol)),
  );
