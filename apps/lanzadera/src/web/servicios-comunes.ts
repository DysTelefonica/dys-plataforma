import { z } from "zod";
import { CABECERA_DE_FONDO } from "../shared/sesion";

/** Lo que la persona puede abrir de los servicios comunes, si están instalados. */
export type ServiciosComunes = { tablero: boolean; catalogo: boolean };
export const SIN_SERVICIOS: ServiciosComunes = { tablero: false, catalogo: false };

/** El menú no espera a esta consulta; pasado este plazo, es como si el servicio no estuviera. */
const LIMITE_MS = 3_000;

const tableroSchema = z.object({ adminGeneral: z.boolean(), aplicaciones: z.array(z.unknown()) });
const catalogosSchema = z.array(z.unknown());

/** `null` si el servicio no está, no contesta a tiempo o responde cualquier otra cosa: también un 401. */
async function preguntar<T>(ruta: string, esquema: z.ZodType<T>, limite: number) {
  try {
    const res = await fetch(ruta, {
      credentials: "same-origin",
      redirect: "error",
      // Lo pide la página sola: no cuenta como actividad de la persona.
      headers: { [CABECERA_DE_FONDO]: "1" },
      signal: AbortSignal.timeout(limite),
    });
    return res.ok ? esquema.parse(await res.json()) : null;
  } catch {
    return null;
  }
}

/**
 * Pregunta al propio servicio qué puede abrir la persona, así que aquí no se repite su regla de quién tramita. Nunca
 * falla: un rechazo suyo no debe avisar de nada ni tomarse por una sesión caducada de la Lanzadera.
 */
export async function consultarServicios(limite = LIMITE_MS): Promise<ServiciosComunes> {
  const [yo, catalogos] = await Promise.all([
    preguntar("/desarrollo/api/me", tableroSchema, limite),
    preguntar("/desarrollo/api/catalogos", catalogosSchema, limite),
  ]);
  return {
    tablero: yo !== null && (yo.adminGeneral || yo.aplicaciones.length > 0),
    catalogo: catalogos !== null && catalogos.length > 0,
  };
}
