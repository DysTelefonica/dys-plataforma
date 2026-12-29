import type { Via } from "../shared/pasos.js";
import type { Columna } from "../shared/tablero.js";
import { aplicacionesVisibles } from "./aplicaciones.js";
import type { Aplicacion } from "./config.js";
import type { Identidad } from "./identidad.js";
import type { Maquina } from "./maquinas.js";

/*
 * Todas las reglas de papel y de columna del tablero, en un solo sitio. Las rutas piden permiso a un
 * `Actor` y consultan `buscarPaso`; no miran la identidad ni comparan columnas por su cuenta. Una persona y un
 * cliente máquina construyen su `Actor` aquí y nada más.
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
  | "subirPantallazo"
  | "retirarPantallazo"
  | "recolocar"
  | "editar";

export type Actor = {
  id: string;
  nombre: string;
  /** Quien actúa de verdad cuando la persona está siendo suplantada. */
  actorReal?: { id: string; nombre: string };
  /** El token personal con el que actúa la persona, si es el pase de un token: queda en el historial. */
  asistente?: { id: number; nombre: string };
  /** Si puede hacer `accion` sobre las tareas de la aplicación `clave`. */
  puede(accion: Accion, clave: string): boolean;
  /** Si las tareas de la aplicación `clave` existen para él: si no, para él son un 404. */
  alcanza(clave: string): boolean;
  /** Si tiene algún papel: sin él, toda la API responde 403. */
  tienePapel: boolean;
  /** La administración general (una máquina nunca lo es). */
  adminGeneral: boolean;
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
  "retirarPantallazo",
  "recolocar",
]);

const SOLO_EN_NOMBRE_PROPIO: ReadonlySet<Accion> = new Set([
  "enviarFicha",
  "retirarPantallazo",
  "recolocar",
]);

/** El papel de una persona: administrador general, o tramitador de las aplicaciones donde tiene su permiso. */
export function actorDePersona(identidad: Identidad, aplicaciones: readonly Aplicacion[]): Actor {
  const suyas = new Set(aplicacionesVisibles(identidad, aplicaciones).map((a) => a.clave));
  const suplantada = identidad.suplantacion !== undefined;
  return {
    id: identidad.usuarioId,
    nombre: identidad.nombre,
    ...(identidad.suplantacion && { actorReal: identidad.suplantacion.actor }),
    ...(identidad.token && {
      asistente: { id: identidad.token.id, nombre: identidad.token.nombre },
    }),
    tienePapel: identidad.adminGeneral || suyas.size > 0,
    adminGeneral: identidad.adminGeneral,
    esMaquina: false,
    alcanza: (clave) => identidad.adminGeneral || suyas.has(clave),
    puedeEnAlguna(accion) {
      return aplicaciones.some((a) => this.puede(accion, a.clave));
    },
    puede(accion, clave) {
      // La ficha de prueba, retirar un pantallazo y recolocar, solo en nombre propio: nunca durante una suplantación, en ningún modo.
      if (SOLO_EN_NOMBRE_PROPIO.has(accion) && suplantada) return false;
      if (identidad.adminGeneral) return true;
      if (SOLO_ADMIN.has(accion)) return false;
      return suyas.has(clave);
    },
  };
}

/** Si `actor` dio de alta la tarea con su cuenta. Sin cuenta guardada (tarea anterior o de una máquina), nadie lo es. */
export const esAutor = (actor: Actor, autorId: string | null): boolean =>
  !actor.esMaquina && autorId !== null && autorId === actor.id;

/**
 * Enviar la ficha de una tarea: el permiso de siempre en su aplicación Y, si no es administración general, haberla
 * propuesto con su cuenta. Los nombres no deciden. Es la única regla: la ruta la usa antes de mirar la tarea y con ella bloqueada.
 */
export const puedeEnviarFicha = (actor: Actor, clave: string, autorId: string | null): boolean =>
  actor.puede("enviarFicha", clave) && (actor.adminGeneral || esAutor(actor, autorId));

/**
 * Editar el título, la descripción y la pantalla: el permiso de siempre en su aplicación Y, si es quien la propuso con su
 * cuenta, solo mientras está en «Propuestas»; la administración general, en cualquier columna menos «Aprobadas» y
 * «Descartadas». Una máquina nunca. Es la única regla: la ruta la usa antes de mirar la tarea y con ella bloqueada.
 */
export const puedeEditar = (
  actor: Actor,
  clave: string,
  autorId: string | null,
  columna: Columna,
): boolean =>
  actor.puede("editar", clave) &&
  (actor.adminGeneral
    ? columna !== "aprobada" && columna !== "descartada"
    : columna === "backlog" && esAutor(actor, autorId));

/** Acciones que exigen `administrar`; el resto de las de escritura se hacen con `actualizar` (o `administrar`). */
const SOLO_ADMINISTRAR: ReadonlySet<Accion> = new Set([
  "crear",
  "planificar",
  "descartar",
  "fechas",
  "solicitantes",
]);
// `solicitantes` (cambiar quién pide) solo con `administrar`; `personas` (cambiar quién resuelve) también con `actualizar`.
const CON_ACTUALIZAR: ReadonlySet<Accion> = new Set([
  "personas",
  "vincular",
  "mover",
  "comentar",
  "subirPantallazo",
]);

/**
 * El papel de un cliente máquina, por sus alcances (los de su fila en la base). `leer` ve todo; `actualizar`
 * vincula y desvincula, pasa a prueba, comenta y sube pantallazos; `administrar` hace además lo de
 * `actualizar` y crea, planifica, pone fechas y descarta. La ficha de prueba no la envía nunca, sean cuales
 * sean sus alcances. Solo trabaja con las aplicaciones configuradas.
 */
export function actorDeMaquina(maquina: Maquina, aplicaciones: readonly Aplicacion[]): Actor {
  const claves = new Set(aplicaciones.map((a) => a.clave));
  const tiene = (alcance: Maquina["alcances"][number]) => maquina.alcances.includes(alcance);
  const permite = (accion: Accion): boolean => {
    if (accion === "ver") return tiene("leer");
    if (SOLO_ADMINISTRAR.has(accion)) return tiene("administrar");
    if (CON_ACTUALIZAR.has(accion)) return tiene("actualizar") || tiene("administrar");
    return false;
  };
  return {
    id: `maquina:${maquina.clientId}`,
    nombre: maquina.autor,
    tienePapel: true,
    adminGeneral: false,
    esMaquina: true,
    alcanza: (clave) => claves.has(clave),
    puedeEnAlguna: permite,
    puede: (accion, clave) => permite(accion) && claves.has(clave),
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
