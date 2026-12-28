import type { Me } from "../shared/me";
import type { Columna, ResumenTarea } from "../shared/tablero";
import { type ExplicacionDestino, esColumnaFinal, explicarDestino } from "./pasos";

export type Suplantacion = "ver" | "actuar" | null;

/** Lo que la persona puede hacer en pantalla; la API vuelve a comprobarlo todo. */
export type Capacidades = {
  papel: "admin" | "tramitador" | "ninguno";
  suplantacion: Suplantacion;
  /** Hay un papel y no es una suplantación de solo lectura. */
  puedeEscribir: boolean;
  /** Cada escritura necesita confirmación explícita y la cabecera `X-Confirmar-Actuar`. */
  confirmaActuar: boolean;
  /** Mover, planificar, fechas, enlaces y descartar: solo administración general. */
  puedeAdministrar: boolean;
  /** La ficha de prueba no se envía en ninguna suplantación. */
  puedeProbar: boolean;
  /** Mover una tarjeta a cualquier columna: la administración general en nombre propio, sin suplantar en ningún modo. */
  puedeRecolocar: boolean;
};

export function capacidades(me: Me): Capacidades {
  const papel = me.adminGeneral ? "admin" : me.aplicaciones.length > 0 ? "tramitador" : "ninguno";
  const suplantacion = me.impersonation?.mode ?? null;
  const puedeEscribir = papel !== "ninguno" && suplantacion !== "ver";
  return {
    papel,
    suplantacion,
    puedeEscribir,
    confirmaActuar: suplantacion === "actuar",
    puedeAdministrar: puedeEscribir && papel === "admin",
    puedeProbar: puedeEscribir && suplantacion === null,
    puedeRecolocar: puedeEscribir && papel === "admin" && suplantacion === null,
  };
}

type Ref = Pick<ResumenTarea, "aplicacionActiva" | "columna">;

/** Una aplicación retirada de la configuración solo se lee. */
export const puedeEscribirEn = (c: Capacidades, t: Pick<ResumenTarea, "aplicacionActiva">) =>
  c.puedeEscribir && t.aplicacionActiva;
/** El movimiento libre: de cualquier columna a cualquier otra, también desde las finales. */
export const puedeRecolocarTarea = (c: Capacidades, t: Pick<ResumenTarea, "aplicacionActiva">) =>
  c.puedeRecolocar && t.aplicacionActiva;
export const puedeMover = (c: Capacidades, t: Ref) =>
  puedeRecolocarTarea(c, t) ||
  (c.puedeAdministrar && t.aplicacionActiva && !esColumnaFinal(t.columna));
/** La ficha la envía la administración general o quien propuso la tarea; el servidor lo vuelve a decidir. */
export const puedeProbarTarea = (c: Capacidades, t: Ref & Pick<ResumenTarea, "esMia">) =>
  c.puedeProbar && t.aplicacionActiva && t.columna === "prueba" && (c.papel === "admin" || t.esMia);

/**
 * Para quien podría escribir pero no es quien propuso la tarea: quién tiene que probarla, en vez de un botón que
 * falla. Sin cuenta de quien la propuso (tarea anterior o de una máquina), la administración general. En una
 * suplantación no se dice nada: ahí la ficha no existe para nadie.
 */
export function quienPrueba(
  c: Capacidades,
  t: Ref & Pick<ResumenTarea, "esMia" | "autor" | "autorConocido">,
): string | null {
  if (!c.puedeProbar || !t.aplicacionActiva || t.columna !== "prueba") return null;
  if (puedeProbarTarea(c, t)) return null;
  return t.autorConocido
    ? `La prueba quien la propuso: ${t.autor}.`
    : "La prueba la hace la administración general.";
}
/**
 * Editar el título, la descripción y la pantalla: quien propuso la tarea, solo en «Propuestas»; la administración
 * general, en cualquier columna menos las finales. Con la suplantación vale la persona suplantada. El servidor lo
 * vuelve a decidir.
 */
export const puedeEditarTarea = (c: Capacidades, t: Ref & Pick<ResumenTarea, "esMia">) =>
  c.puedeEscribir &&
  t.aplicacionActiva &&
  (c.papel === "admin" ? !esColumnaFinal(t.columna) : t.columna === "backlog" && t.esMia);
/** Solicitantes y resolutores los cambia la administración en cualquier columna. */
export const puedeCambiarPersonas = (c: Capacidades, t: Pick<ResumenTarea, "aplicacionActiva">) =>
  c.puedeAdministrar && t.aplicacionActiva;
/** Con un enlace se abre o se sigue la ronda: solo en desarrollo y en prueba, y solo administración. */
export const puedeEnlazar = (c: Capacidades, t: Ref) =>
  c.puedeAdministrar &&
  t.aplicacionActiva &&
  (t.columna === "desarrollo" || t.columna === "prueba");

/**
 * Un enlace olvidado en una ronda ya cerrada (con la ficha enviada) solo lo añade una persona de la administración
 * general, con motivo, en cualquier columna. Nada de una ronda cerrada se cambia ni se quita.
 */
export const puedeAnadirOlvidado = (c: Capacidades, t: Ref) =>
  c.puedeAdministrar && t.aplicacionActiva;

/**
 * Retirar un pantallazo subido por error es solo de la administración general, y nunca suplantando: ni en «ver»
 * ni en «actuar». En cualquier columna, también con la ronda cerrada.
 */
export const puedeRetirarPantallazo = (c: Capacidades, t: Pick<ResumenTarea, "aplicacionActiva">) =>
  c.puedeAdministrar && c.suplantacion === null && t.aplicacionActiva;

/** Columnas donde un pantallazo nuevo va a la propuesta (en «Para prueba» va a la ronda; en las cerradas, no cabe). */
const COLUMNAS_PROPUESTA: readonly Columna[] = [
  "backlog",
  "planificada",
  "desarrollo",
  "rechazada",
];
export const puedeAnadirAPropuesta = (c: Capacidades, t: Ref) =>
  c.puedeEscribir && t.aplicacionActiva && COLUMNAS_PROPUESTA.includes(t.columna);

/** Por qué «Descartar…» está desactivado, y por dónde se descarta si se puede; vacío si está activo o ya es final. */
export function pistaDescartar(c: Capacidades, t: Ref): string {
  if (t.columna === "backlog" || esColumnaFinal(t.columna)) return "";
  return puedeRecolocarTarea(c, t)
    ? "Para descartarla desde esta columna, use «Mover a…». "
    : "Descartar solo es posible desde Propuestas. ";
}

/**
 * Si la persona puede soltar la tarjeta en esa columna: con el movimiento libre vale cualquier otra columna; si no, el
 * paso tiene que existir y ella, poder mover la tarea.
 */
export function explicarSoltar(c: Capacidades, t: Ref, a: Columna): ExplicacionDestino {
  if (puedeRecolocarTarea(c, t)) {
    return t.columna === a
      ? { permitido: false, mensaje: "La tarea ya está en esa columna." }
      : { permitido: true };
  }
  const paso = explicarDestino(t.columna, a);
  if (!paso.permitido || puedeMover(c, t)) return paso;
  return { permitido: false, mensaje: "No tiene permiso para mover esta tarea." };
}
