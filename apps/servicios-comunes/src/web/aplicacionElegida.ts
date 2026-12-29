export const TODAS = "todas";
export const RETIRADAS = "retiradas";

export type Almacen = Pick<Storage, "getItem" | "setItem">;

/** La última elección se recuerda por identificador opaco de persona: dos personas en el mismo equipo no se pisan ni se guarda su nombre. */
export const claveAlmacen = (personaId: string): string => `dys.tareas.app.${personaId}`;

/**
 * La aplicación que se muestra: la guardada si sigue siendo válida; con una sola aplicación, esa;
 * si no, «todas». «Retiradas» solo existe para el administrador general.
 */
export function resolverElegida(
  guardada: string | null,
  claves: readonly string[],
  admin: boolean,
): string {
  // Con una sola aplicación no hay selector desde el que salir de otra elección.
  if (claves.length === 1) return claves[0] ?? TODAS;
  if (guardada === RETIRADAS && admin) return RETIRADAS;
  if (guardada && (guardada === TODAS || claves.includes(guardada))) return guardada;
  return TODAS;
}

export function leerElegida(
  almacen: Almacen | null,
  personaId: string,
  claves: readonly string[],
  admin: boolean,
): string {
  let guardada: string | null = null;
  try {
    guardada = almacen?.getItem(claveAlmacen(personaId)) ?? null;
  } catch {
    // Sin almacenamiento (modo privado, política): se parte de «todas».
  }
  return resolverElegida(guardada, claves, admin);
}

export function guardarElegida(almacen: Almacen | null, personaId: string, valor: string): void {
  try {
    almacen?.setItem(claveAlmacen(personaId), valor);
  } catch {
    // Recordar es una ayuda: si no se puede, la elección sigue valiendo en esta sesión.
  }
}

/** El selector solo se dibuja con más de una aplicación. */
export const hayVariasAplicaciones = (claves: readonly string[]): boolean => claves.length > 1;

/** Si esta persona ya eligió alguna vez (hay algo guardado): solo entonces tiene sentido hablar de recordar. */
export function hayElegidaGuardada(almacen: Almacen | null, personaId: string): boolean {
  try {
    return (almacen?.getItem(claveAlmacen(personaId)) ?? null) !== null;
  } catch {
    return false;
  }
}

/** El final de la línea de información: solo con selector y tras una elección; sin repetir el nombre de la aplicación. */
export const avisoRecuerdo = ({ varias, haElegido }: { varias: boolean; haElegido: boolean }) =>
  varias && haElegido ? " Se recordará su elección la próxima vez." : "";

/**
 * La aplicación que pide la dirección (`tareas/<clave>`, colgada de la base de la web); sin ella, `null`. Quien
 * la usa comprueba si la persona la tramita: una clave desconocida no se cambia por otra.
 */
export function aplicacionDeLaDireccion(
  camino: string,
  base: string = import.meta.env.BASE_URL,
): string | null {
  if (!camino.startsWith(base)) return null;
  return /^tareas\/([^/]+)\/?$/.exec(camino.slice(base.length))?.[1] ?? null;
}
