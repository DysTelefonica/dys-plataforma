import { AUD_SERVICIOS_COMUNES } from "@dys/identidad/pase-esquema";
import { AMBITOS } from "../shared/ambitos.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";

/** Una aplicación que ha declarado que admite tokens personales. */
export type AplicacionConToken = {
  /** Su clave en el catálogo de ámbitos (`AMBITOS`): la que lleva delante cada ámbito. */
  clave: string;
  /** La `aud` del pase que se le emite, o `null` si las rutas viven en la propia Lanzadera. */
  aud: string | null;
  /** Cómo se llama para quien usa el token. */
  nombre: string;
  /** El camino bajo el que la puerta la sirve: `/` si vive en la Lanzadera, `/clave/` si es una aplicación aparte. Nunca una dirección completa. */
  base: string;
};

/**
 * Las aplicaciones que admiten tokens. Una aplicación aparte se añade aquí, con una línea, cuando comprueba los ámbitos
 * en cada operación y verifica el pase con `admiteTokens`; la Lanzadera solo emite el pase de un token (`v: 2`) para las
 * que tienen `aud` distinto de `null`. Las de `aud: null` viven en la propia Lanzadera bajo `/`.
 */
export const APLICACIONES_CON_TOKEN: readonly AplicacionConToken[] = [
  { clave: "tablero", aud: AUD_SERVICIOS_COMUNES, nombre: "Desarrollo", base: "/desarrollo/" },
  { clave: "expedientes", aud: "expedientes", nombre: "Expedientes", base: "/expedientes/" },
  { clave: "personas", aud: null, nombre: "Personas", base: "/" },
  { clave: "permisos", aud: null, nombre: "Permisos", base: "/" },
];

const BASE = /^\/[a-z0-9-]+\/$/;

/**
 * Comprueba una lista de aplicaciones que admiten tokens y la devuelve: cada una tiene que estar en el catálogo de
 * ámbitos y disponible, tener un pase conocido con un camino como `/clave/` (o `aud: null` con base `/` si vive en la
 * Lanzadera) y no repetirse. Una lista mal escrita impide arrancar.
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
      : a.aud === null
        ? a.base !== "/"
          ? "su base debe ser / cuando vive en la Lanzadera"
          : a.nombre.trim() === ""
            ? "no tiene nombre"
            : claves.has(a.clave)
              ? "está repetida"
              : null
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
    if (a.aud !== null) pases.add(a.aud);
  }
  return lista;
}
