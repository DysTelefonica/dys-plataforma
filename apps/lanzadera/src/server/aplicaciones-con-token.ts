import { AUD_SERVICIOS_COMUNES } from "@dys/identidad/pase-esquema";
import { AMBITOS } from "../shared/ambitos.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";

/** Una aplicación que ha declarado que admite tokens personales. */
export type AplicacionConToken = {
  /** Su clave en el catálogo de ámbitos (`AMBITOS`): la que lleva delante cada ámbito. */
  clave: string;
  /** La `aud` del pase que se le emite. */
  aud: string;
  /** Cómo se llama para quien usa el token. */
  nombre: string;
  /** El camino bajo el que la puerta la sirve, con barra al principio y al final. Nunca una dirección completa. */
  base: string;
};

/**
 * Las aplicaciones que admiten tokens. Hoy, solo el tablero. Una aplicación se añade aquí, con una línea, cuando
 * comprueba los ámbitos en cada operación y verifica el pase con `admiteTokens`; la Lanzadera solo emite el pase de un
 * token (`v: 2`) para las de esta lista.
 */
export const APLICACIONES_CON_TOKEN: readonly AplicacionConToken[] = [
  { clave: "tablero", aud: AUD_SERVICIOS_COMUNES, nombre: "Desarrollo", base: "/desarrollo/" },
];

const BASE = /^\/[a-z0-9-]+\/$/;

/**
 * Comprueba una lista de aplicaciones que admiten tokens y la devuelve: cada una tiene que estar en el catálogo de
 * ámbitos y disponible, tener un pase conocido, un camino como `/clave/` y no repetirse. Una lista mal escrita
 * impide arrancar.
 */
export function validarAplicacionesConToken(
  lista: readonly AplicacionConToken[],
): readonly AplicacionConToken[] {
  const auds = new Set([AUD_SERVICIOS_COMUNES, ...APLICACIONES_LEGACY.map((a) => a.clave)]);
  const claves = new Set<string>();
  const pases = new Set<string>();
  for (const a of lista) {
    const catalogada = AMBITOS.find((c) => c.clave === a.clave);
    const motivo = !catalogada?.disponible
      ? "no está disponible en el catálogo de ámbitos"
      : !auds.has(a.aud)
        ? "su pase no es de una aplicación conocida"
        : !BASE.test(a.base)
          ? "su base no es un camino como /clave/"
          : a.nombre.trim() === ""
            ? "no tiene nombre"
            : claves.has(a.clave) || pases.has(a.aud)
              ? "está repetida"
              : null;
    if (motivo) throw new Error(`Aplicación con token «${a.clave}»: ${motivo}`);
    claves.add(a.clave);
    pases.add(a.aud);
  }
  return lista;
}
