/** Lo que la persona puede abrir de los servicios comunes, si están instalados. */
export type ServiciosComunes = { tablero: boolean; catalogo: boolean };
export const SIN_SERVICIOS: ServiciosComunes = { tablero: false, catalogo: false };

/** El menú no espera a esta consulta; pasado este plazo, es como si el servicio no estuviera. */
const LIMITE_MS = 3_000;

type Tablero = { adminGeneral: boolean; aplicaciones: { clave?: unknown }[] };

const esTablero = (dato: unknown): dato is Tablero => {
  const { adminGeneral, aplicaciones } = (dato ?? {}) as Partial<Tablero>;
  return typeof adminGeneral === "boolean" && Array.isArray(aplicaciones);
};

/** `null` si el servicio no está, no contesta a tiempo o responde cualquier otra cosa: también un 401. */
async function preguntar<T>(ruta: string, esperado: (dato: unknown) => dato is T, limite: number) {
  try {
    const res = await fetch(ruta, {
      credentials: "same-origin",
      redirect: "error",
      // Lo pide la página sola: para la Lanzadera no cuenta como actividad de la persona.
      headers: { "x-peticion-de-fondo": "1" },
      signal: AbortSignal.timeout(limite),
    });
    if (!res.ok) return null;
    const dato: unknown = await res.json();
    return esperado(dato) ? dato : null;
  } catch {
    return null;
  }
}

/**
 * Si la persona tiene algo que hacer en el tablero: en el de `aplicacion`, o en el de alguna si no se dice cuál.
 * Se le pregunta al propio servicio, así que aquí no se repite su regla de quién tramita. Nunca falla: un rechazo
 * suyo no debe avisar de nada ni tomarse por una sesión caducada.
 */
export async function consultarTablero(
  aplicacion?: string,
  limite: number = LIMITE_MS,
): Promise<boolean> {
  const yo = await preguntar("/desarrollo/api/me", esTablero, limite);
  if (!yo) return false;
  // A quien administra le llegan todas las aplicaciones que el tablero conoce.
  if (aplicacion) return yo.aplicaciones.some((a) => a?.clave === aplicacion);
  return yo.adminGeneral || yo.aplicaciones.length > 0;
}

/** El tablero de cualquier aplicación y los catálogos. Tampoco falla nunca. */
export async function consultarServicios(limite: number = LIMITE_MS): Promise<ServiciosComunes> {
  const [tablero, catalogos] = await Promise.all([
    consultarTablero(undefined, limite),
    preguntar("/desarrollo/api/catalogos", (dato) => Array.isArray(dato), limite),
  ]);
  return { tablero, catalogo: catalogos !== null && catalogos.length > 0 };
}
