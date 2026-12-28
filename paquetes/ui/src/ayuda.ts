/** Categorías editoriales de la ayuda integrada. */
export type CategoriaAyuda = "primeros-pasos" | "como-hacer" | "referencia" | "explicacion";

/** Etiquetas visibles para cada categoría de ayuda. */
export const ETIQUETAS_CATEGORIA: Record<CategoriaAyuda, string> = {
  "primeros-pasos": "Primeros pasos",
  "como-hacer": "Cómo hacer…",
  referencia: "Referencia",
  explicacion: "Explicación",
};

/** Captura de pantalla asociada a un artículo de ayuda. */
export type CapturaAyuda = {
  src: string;
  alt: string;
  pie: string;
};

/** Artículo individual del catálogo de ayuda de una aplicación. */
export type ArticuloAyuda<Rol extends string = string> = {
  id: string;
  titulo: string;
  resumen: string;
  categoria: CategoriaAyuda;
  /** Rutas de la aplicación donde este artículo es contextual (admite segmentos `:param`). */
  rutas?: readonly string[];
  /** Roles que pueden ver este artículo; sin valor o vacío lo ven todos. */
  roles?: readonly Rol[];
  /** Palabras clave y sinónimos web para mejorar la búsqueda. */
  palabrasClave?: readonly string[];
  /** Capturas de pantalla opcionales de la aplicación web. */
  capturas?: readonly CapturaAyuda[];
  /** Pasos numerados para completar la tarea. */
  pasos?: readonly string[];
  /** Párrafos explicativos o de referencia. */
  contenido: readonly string[];
  /** Huellas SHA-256 (12 hex) por fichero de la aplicación revisado para este artículo. */
  revisado?: Readonly<Record<string, string>>;
};

/** Novedad reciente de la aplicación mostrada en el Centro de Ayuda. */
export type NovedadAyuda = {
  fecha: string;
  titulo: string;
  resumen: string;
};

/** Información de soporte e incidencias del Centro de Ayuda. */
export type SoporteAyuda = {
  canal: string;
  indicaciones: string;
  enlacePropuestas?: { destino: string; texto: string };
};

const PRIORIDAD_CONTEXTUAL: Record<CategoriaAyuda, number> = {
  "como-hacer": 0,
  referencia: 1,
  "primeros-pasos": 2,
  explicacion: 3,
};

/** Normaliza texto para búsquedas: minúsculas, sin tildes y con espacios colapsados. */
export function normalizarTextoAyuda(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

function limpiarRuta(ruta: string): string {
  const sinConsulta = (ruta.split(/[?#]/)[0] ?? "").trim();
  if (!sinConsulta || sinConsulta === "/") return "/";
  const limpia = sinConsulta.replace(/\/+$/, "");
  return limpia || "/";
}

/** Comprueba si `pathname` coincide con un patrón exacto o con segmentos `:param`. */
export function coincideRutaAyuda(patron: string, pathname: string): boolean {
  const p = limpiarRuta(patron);
  const actual = limpiarRuta(pathname);
  if (p === actual) return true;
  if (p === "/" || actual === "/") return false;

  const segPatron = p.split("/");
  const segActual = actual.split("/");
  if (segPatron.length !== segActual.length) return false;

  for (let i = 0; i < segPatron.length; i += 1) {
    const esperado = segPatron[i];
    const recibido = segActual[i];
    if (esperado === undefined || recibido === undefined) return false;
    if (esperado.startsWith(":")) {
      if (recibido.length === 0) return false;
      continue;
    }
    if (esperado !== recibido) return false;
  }
  return true;
}

/** Filtra elementos por rol; quienes no declaran roles (o lista vacía) son visibles para todos. */
export function filtrarPorRol<T extends { roles?: readonly string[] }>(
  elementos: readonly T[],
  rol?: string,
): T[] {
  return elementos.filter(
    (e) => !e.roles || e.roles.length === 0 || (rol !== undefined && e.roles.includes(rol)),
  );
}

/** Devuelve los artículos visibles para `rol` que aplican a `pathname`, priorizando guías prácticas y referencia. */
export function articulosContextuales<Rol extends string>(
  articulos: readonly ArticuloAyuda<Rol>[],
  pathname: string,
  rol?: Rol,
): ArticuloAyuda<Rol>[] {
  return filtrarPorRol(articulos, rol)
    .filter((a) => a.rutas?.some((patron) => coincideRutaAyuda(patron, pathname)) ?? false)
    .sort((a, b) => PRIORIDAD_CONTEXTUAL[a.categoria] - PRIORIDAD_CONTEXTUAL[b.categoria]);
}

/** Busca artículos por consulta, rol y categoría; prioriza coincidencias en título y palabras clave. */
export function buscarArticulosAyuda<Rol extends string>(
  articulos: readonly ArticuloAyuda<Rol>[],
  consulta: string,
  opciones?: { rol?: Rol; categoria?: CategoriaAyuda | "todas" },
): ArticuloAyuda<Rol>[] {
  const porRol = filtrarPorRol(articulos, opciones?.rol);
  const categoria = opciones?.categoria;
  const candidatos =
    categoria && categoria !== "todas" ? porRol.filter((a) => a.categoria === categoria) : porRol;

  const consultaNorm = normalizarTextoAyuda(consulta);
  if (!consultaNorm) return candidatos;

  const tokens = consultaNorm.split(" ").filter(Boolean);
  const puntuados: { articulo: ArticuloAyuda<Rol>; puntuacion: number; indice: number }[] = [];

  for (let indice = 0; indice < candidatos.length; indice += 1) {
    const articulo = candidatos[indice];
    if (!articulo) continue;

    const tituloNorm = normalizarTextoAyuda(articulo.titulo);
    const clavesNorm = normalizarTextoAyuda((articulo.palabrasClave ?? []).join(" "));
    const cuerpoNorm = normalizarTextoAyuda(
      [
        articulo.titulo,
        articulo.resumen,
        ...(articulo.palabrasClave ?? []),
        ...(articulo.pasos ?? []),
        ...articulo.contenido,
      ].join(" "),
    );

    if (!tokens.every((t) => cuerpoNorm.includes(t))) continue;

    let puntuacion = 0;
    for (const token of tokens) {
      if (tituloNorm.includes(token)) puntuacion += 3;
      if (clavesNorm.includes(token)) puntuacion += 2;
    }
    if (tituloNorm.includes(consultaNorm)) puntuacion += 4;
    if (clavesNorm.includes(consultaNorm)) puntuacion += 3;

    puntuados.push({ articulo, puntuacion, indice });
  }

  puntuados.sort((a, b) => b.puntuacion - a.puntuacion || a.indice - b.indice);
  return puntuados.map((p) => p.articulo);
}

/** Aviso del panel de ayuda cuando la pantalla no tiene guías propias. */
export const TEXTO_SIN_GUIAS_PANTALLA =
  "No hay guías específicas para esta pantalla. Le mostramos los primeros pasos:";

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

/**
 * Muestra una fecha de novedad en castellano («diciembre de 2026», «1 de diciembre de 2026»).
 * Solo interpreta `AAAA-MM` y `AAAA-MM-DD` reales, sin pasar por zonas horarias; cualquier otro
 * valor se devuelve tal como llegó.
 */
export function formatearFechaNovedad(fecha: string): string {
  const partes = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(fecha);
  if (!partes) return fecha;
  const anio = Number(partes[1]);
  const mes = Number(partes[2]);
  const nombreMes = MESES[mes - 1];
  if (!nombreMes) return fecha;
  if (partes[3] === undefined) return `${nombreMes} de ${anio}`;
  const dia = Number(partes[3]);
  const diasDelMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  if (dia < 1 || dia > diasDelMes) return fecha;
  return `${dia} de ${nombreMes} de ${anio}`;
}

/** Diálogos modales: un `<dialog>` abierto con `showModal()` o un elemento `role="dialog"` con `aria-modal="true"`. */
const SELECTOR_DIALOGO_MODAL = 'dialog[open]:modal, [role="dialog"][aria-modal="true"]';

/** Indica si hay un diálogo modal abierto bajo `raiz` (normalmente `document`). */
export function hayDialogoModalAbierto(raiz: {
  querySelector(selector: string): unknown;
}): boolean {
  return raiz.querySelector(SELECTOR_DIALOGO_MODAL) !== null;
}

/** Datos de una pulsación y del estado de la página relevantes para el atajo de ayuda. */
export type EntradaTecladoAyuda = {
  tecla: string;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  /** El panel de ayuda está abierto. */
  abierto: boolean;
  /** El foco está en un campo de texto editable. */
  campoEditable: boolean;
  /** Hay un diálogo modal abierto. */
  modalAbierto: boolean;
  /** Si el atajo de teclado «?» está activado (por defecto `true`). */
  atajoActivo?: boolean;
};

/**
 * Decide qué hace el teclado con el panel de ayuda: `"alternar"` («?»), `"cerrar"` (Escape con el
 * panel abierto) o `null` (nada). Con un diálogo modal abierto no hace nada: Escape es del diálogo.
 */
export function accionTecladoAyuda(entrada: EntradaTecladoAyuda): "alternar" | "cerrar" | null {
  if (entrada.modalAbierto) return null;
  if (entrada.tecla === "Escape") return entrada.abierto ? "cerrar" : null;
  if (entrada.atajoActivo === false) return null;
  if (entrada.tecla !== "?" || entrada.ctrl || entrada.meta || entrada.alt) return null;
  return entrada.campoEditable ? null : "alternar";
}
