export type PreferenciaTema = "sistema" | "claro" | "oscuro";
export type TemaResuelto = "claro" | "oscuro";

/** Clave única compartida en `localStorage` para recordar la preferencia de tema en todo el dominio. */
export const CLAVE_TEMA = "dys.tema";

const MEDIA_OSCURO = "(prefers-color-scheme: dark)";

/**
 * Fragmento en línea para `index.html` (antes del primer pintado) que aplica `data-tema="oscuro"`
 * sin destello claro cuando el usuario o el equipo prefieren tema oscuro.
 */
export const SCRIPT_TEMA_INICIAL =
  '(function(){try{var p=localStorage.getItem("dys.tema");var o=p==="oscuro"||(p!=="claro"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(o)document.documentElement.setAttribute("data-tema","oscuro");}catch(e){}})();';

function esPreferenciaValida(valor: unknown): valor is PreferenciaTema {
  return valor === "sistema" || valor === "claro" || valor === "oscuro";
}

function obtenerAlmacen(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Lee la preferencia guardada (`"sistema"`, `"claro"` u `"oscuro"`). Ante error o ausencia, devuelve `"sistema"`. */
export function leerPreferenciaTema(almacen?: Pick<Storage, "getItem"> | null): PreferenciaTema {
  const origen = almacen === undefined ? obtenerAlmacen() : almacen;
  if (!origen) return "sistema";
  try {
    const valor = origen.getItem(CLAVE_TEMA);
    return esPreferenciaValida(valor) ? valor : "sistema";
  } catch {
    return "sistema";
  }
}

/** Guarda la preferencia de tema en el almacenamiento local, tolerando entornos restringidos. */
export function guardarPreferenciaTema(
  preferencia: PreferenciaTema,
  almacen?: Pick<Storage, "setItem"> | null,
): void {
  const destino = almacen === undefined ? obtenerAlmacen() : almacen;
  if (!destino) return;
  try {
    destino.setItem(CLAVE_TEMA, preferencia);
  } catch {
    // Entornos sin almacenamiento persistente (p. ej. navegación privada estricta).
  }
}

/** Indica si el sistema operativo prefiere esquema oscuro. */
export function sistemaPrefiereOscuro(media?: Pick<MediaQueryList, "matches"> | null): boolean {
  if (media) return Boolean(media.matches);
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia(MEDIA_OSCURO).matches;
  }
  return false;
}

/** Resuelve una preferencia (`"sistema" | "claro" | "oscuro"`) al tema efectivo (`"claro" | "oscuro"`). */
export function resolverTema(
  preferencia: PreferenciaTema,
  oscuroSistema = sistemaPrefiereOscuro(),
): TemaResuelto {
  if (preferencia === "claro") return "claro";
  if (preferencia === "oscuro") return "oscuro";
  return oscuroSistema ? "oscuro" : "claro";
}

/** Aplica o retira `data-tema="oscuro"` en el elemento raíz (`<html>`). */
export function aplicarTema(tema: TemaResuelto, raiz?: HTMLElement | null): TemaResuelto {
  const destino =
    raiz === undefined ? (typeof document !== "undefined" ? document.documentElement : null) : raiz;
  if (destino) {
    if (tema === "oscuro") destino.setAttribute("data-tema", "oscuro");
    else destino.removeAttribute("data-tema");
  }
  return tema;
}

export type OpcionesIniciarTema = {
  almacen?: Pick<Storage, "getItem"> | null;
  raiz?: HTMLElement | null;
  media?: Pick<MediaQueryList, "matches" | "addEventListener" | "removeEventListener"> | null;
  onCambio?: (tema: TemaResuelto) => void;
};

/**
 * Aplica el tema inicial y suscribe el documento a cambios de `prefers-color-scheme`
 * mientras la preferencia siga siendo `"sistema"`. Devuelve la función de limpieza.
 */
export function iniciarTema(opciones: OpcionesIniciarTema = {}): () => void {
  const media =
    opciones.media === undefined
      ? typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia(MEDIA_OSCURO)
        : null
      : opciones.media;

  const inicial = resolverTema(leerPreferenciaTema(opciones.almacen), Boolean(media?.matches));
  aplicarTema(inicial, opciones.raiz);

  if (!media || typeof media.addEventListener !== "function") {
    return () => {};
  }

  const alCambiarSistema = (evento: MediaQueryListEvent) => {
    if (leerPreferenciaTema(opciones.almacen) !== "sistema") return;
    const resuelto = resolverTema("sistema", evento.matches);
    aplicarTema(resuelto, opciones.raiz);
    opciones.onCambio?.(resuelto);
  };

  media.addEventListener("change", alCambiarSistema);
  return () => {
    media.removeEventListener("change", alCambiarSistema);
  };
}
