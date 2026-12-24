import type { Via } from "../shared/pasos.js";
import { aplicacionesVisibles } from "./aplicaciones.js";
import type { Aplicacion } from "./config.js";
import type { Identidad } from "./identidad.js";

/*
 * Todas las reglas de papel y de columna del tablero, en un solo sitio. Las rutas piden permiso a un
 * `Actor` y consultan `buscarPaso`; no miran la identidad ni comparan columnas por su cuenta. El `Actor` de una
 * persona se construye aquí y nada más.
 */

export type Accion =
  | "ver"
  | "crear"
  | "planificar"
  | "descartar"
  | "fechas"
  | "personas"
  | "solicitantes"
  | "vincular"
  | "vincularCerrada"
  | "mover"
  | "enviarFicha"
  | "comentar"
  | "subirPantallazo";

export type Actor = {
  id: string;
  nombre: string;
  /** Quien actúa de verdad cuando la persona está siendo suplantada. */
  actorReal?: { id: string; nombre: string };
  /** Si puede hacer `accion` sobre las tareas de la aplicación `clave`. */
  puede(accion: Accion, clave: string): boolean;
  /** Si las tareas de la aplicación `clave` existen para él: si no, para él son un 404. */
  alcanza(clave: string): boolean;
  /** Si tiene algún papel: sin él, toda la API responde 403. */
  tienePapel: boolean;
  /** Un cliente máquina: su permiso no depende de la tarea, así que se exige antes de mirarla. */
  esMaquina: boolean;
  /** Si podría hacer `accion` en alguna aplicación. */
  puedeEnAlguna(accion: Accion): boolean;
};

const SOLO_ADMIN: ReadonlySet<Accion> = new Set([
  "planificar",
  "descartar",
  "fechas",
  "personas",
  "solicitantes",
  "vincular",
  "vincularCerrada",
  "mover",
]);

/** El papel de una persona: administrador general, o tramitador de las aplicaciones donde tiene su permiso. */
export function actorDePersona(identidad: Identidad, aplicaciones: readonly Aplicacion[]): Actor {
  const suyas = new Set(aplicacionesVisibles(identidad, aplicaciones).map((a) => a.clave));
  const suplantada = identidad.suplantacion !== undefined;
  return {
    id: identidad.usuarioId,
    nombre: identidad.nombre,
    ...(identidad.suplantacion && { actorReal: identidad.suplantacion.actor }),
    tienePapel: identidad.adminGeneral || suyas.size > 0,
    esMaquina: false,
    alcanza: (clave) => identidad.adminGeneral || suyas.has(clave),
    puedeEnAlguna(accion) {
      return aplicaciones.some((a) => this.puede(accion, a.clave));
    },
    puede(accion, clave) {
      // La ficha de prueba es de quien prueba: nunca durante una suplantación, en ningún modo.
      if (accion === "enviarFicha" && suplantada) return false;
      if (identidad.adminGeneral) return true;
      if (SOLO_ADMIN.has(accion)) return false;
      return suyas.has(clave);
    },
  };
}

/** La acción que exige cada vía, para comprobar el papel antes de mirar el estado de la tarea. */
export const ACCION_DE_VIA: Record<Via, Accion> = {
  planificar: "planificar",
  descartar: "descartar",
  issue: "vincular",
  mover: "mover",
  ficha: "enviarFicha",
};
