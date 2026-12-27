/** Una aplicación del menú común. `estado` sale de la dirección: `web` si la tiene, `access` si no. */
export type AplicacionMarco = {
  clave: string;
  nombre: string;
  url: string | null;
  estado: "web" | "access";
};
export type SuplantacionMarco = { modo: "ver" | "actuar"; nombre: string; finPrevisto: string };
/** Lo que la Lanzadera cuenta de la persona que está viendo la aplicación. */
export type Marco = {
  persona: { nombre: string; cargo: string };
  aplicaciones: AplicacionMarco[];
  suplantacion: SuplantacionMarco | null;
};

/** El menú no espera a esta consulta; pasado este plazo, es como si la Lanzadera no contestara. */
const LIMITE_MS = 3_000;

const esObjeto = (dato: unknown): dato is Record<string, unknown> =>
  typeof dato === "object" && dato !== null && !Array.isArray(dato);

/**
 * Solo vale una ruta de este mismo sitio (una sola `/` al principio) o una dirección https. Cualquier otra cosa
 * (`javascript:`, `//otro`, `/\otro`, `http:`) no se enlaza.
 */
function direccionSegura(url: unknown): string | null {
  if (typeof url !== "string" || /[\p{Cc}\s]/u.test(url)) return null;
  if (/^\/(?![/\\])/.test(url)) return url;
  if (!/^https:\/\//i.test(url)) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** `null` si no es una aplicación: se descarta sin afectar a las demás. */
function aplicacion(dato: unknown): AplicacionMarco | null {
  if (!esObjeto(dato) || typeof dato.clave !== "string" || typeof dato.nombre !== "string") {
    return null;
  }
  const url = direccionSegura(dato.url);
  return { clave: dato.clave, nombre: dato.nombre, url, estado: url ? "web" : "access" };
}

/** `undefined` si está mal formada; `null` si no hay suplantación. */
function suplantacion(dato: unknown): SuplantacionMarco | null | undefined {
  if (dato === undefined || dato === null) return null;
  if (
    !esObjeto(dato) ||
    (dato.modo !== "ver" && dato.modo !== "actuar") ||
    typeof dato.nombre !== "string" ||
    typeof dato.finPrevisto !== "string"
  ) {
    return undefined;
  }
  return { modo: dato.modo, nombre: dato.nombre, finPrevisto: dato.finPrevisto };
}

/** `null` si la respuesta no tiene la forma esperada. Los campos desconocidos se ignoran y los opcionales pueden faltar. */
function aMarco(dato: unknown): Marco | null {
  if (!esObjeto(dato) || !esObjeto(dato.persona) || !Array.isArray(dato.aplicaciones)) return null;
  const { nombre, cargo } = dato.persona;
  if (typeof nombre !== "string") return null;
  const susp = suplantacion(dato.suplantacion);
  if (susp === undefined) return null;
  return {
    persona: { nombre, cargo: typeof cargo === "string" ? cargo : "" },
    aplicaciones: dato.aplicaciones.flatMap((a) => aplicacion(a) ?? []),
    suplantacion: susp,
  };
}

/**
 * Pregunta a la Lanzadera, en la raíz de este mismo dominio, qué aplicaciones tiene la persona. La llama la
 * aplicación, no los componentes. Nunca falla ni escribe en consola: `null` si no contesta a tiempo, responde un
 * error (también un 401) o algo que no es lo esperado; quien la use enseña entonces solo sus secciones y «Volver a
 * la Lanzadera».
 */
export async function consultarMarco(limite: number = LIMITE_MS): Promise<Marco | null> {
  try {
    const res = await fetch("/api/marco", {
      credentials: "same-origin",
      redirect: "error",
      // Lo pide la página sola: para la Lanzadera no cuenta como actividad de la persona.
      headers: { "x-peticion-de-fondo": "1" },
      signal: AbortSignal.timeout(limite),
    });
    if (!res.ok) return null;
    return aMarco(await res.json());
  } catch {
    return null;
  }
}
