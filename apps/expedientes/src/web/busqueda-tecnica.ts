import type { CriteriosTecnicos } from "../shared/busqueda-tecnica";
import { estadoTexto } from "./etiquetas";

/** Los cinco criterios de la Búsqueda Simplificada, en el orden del formulario y de la dirección. */
export const CLAVES = [
  "q",
  "estado",
  "codexp",
  "miembro",
  "empresa",
] as const satisfies readonly (keyof CriteriosTecnicos)[];
export type ClaveTecnica = (typeof CLAVES)[number];

export const ETIQUETA: Record<ClaveTecnica, string> = {
  q: "Palabra clave",
  estado: "Estado",
  codexp: "Nº Exp",
  miembro: "Miembro del proyecto",
  empresa: "Empresa",
};

/** Los criterios vigentes según la dirección; lo que falta o está en blanco es «Todos». */
export function leerCriterios(params: URLSearchParams): CriteriosTecnicos {
  const criterios: CriteriosTecnicos = {};
  for (const clave of CLAVES) {
    const valor = params.get(clave)?.trim();
    if (valor) criterios[clave] = valor;
  }
  return criterios;
}

/** Los criterios como dirección del navegador y como consulta de la API: solo los que filtran. */
export function escribirCriterios(criterios: CriteriosTecnicos): URLSearchParams {
  const params = new URLSearchParams();
  for (const clave of CLAVES) {
    const valor = criterios[clave]?.trim();
    if (valor) params.set(clave, valor);
  }
  return params;
}

export type Activo = { clave: ClaveTecnica; etiqueta: string; valor: string };

/** Un elemento por criterio que filtra: es lo que muestran los chips quitables. */
export function criteriosActivos(criterios: CriteriosTecnicos): Activo[] {
  const activos: Activo[] = [];
  for (const clave of CLAVES) {
    const valor = criterios[clave]?.trim();
    if (!valor) continue;
    const texto = clave === "q" ? `«${valor}»` : clave === "estado" ? estadoTexto(valor) : valor;
    activos.push({ clave, etiqueta: ETIQUETA[clave], valor: texto });
  }
  return activos;
}

/** Los mismos criterios sin uno («Ver Todos» de ese campo). */
export function sinCriterio(criterios: CriteriosTecnicos, clave: ClaveTecnica): CriteriosTecnicos {
  const { [clave]: _quitado, ...resto } = criterios;
  return resto;
}

/** El `CodExp` de la lista que es igual al texto escrito (sin mayúsculas), o `undefined` si no hay. */
export function codExpDe(texto: string, codigos: readonly string[]): string | undefined {
  const buscado = texto.trim().toLowerCase();
  return buscado === "" ? undefined : codigos.find((c) => c.toLowerCase() === buscado);
}

// ── Lista virtualizada ─────────────────────────────────────────────────────────────────────────

/** Alto de cada fila y de la cabecera fija, en px: la ventana se calcula con ellos. */
export const ALTO_FILA = 32;
export const ALTO_CABECERA = 32;
const MARGEN_FILAS = 8;

/** Las filas que se pintan (`desde` incluida, `hasta` excluida) para el desplazamiento y el alto del visor. */
export function ventana(total: number, desplazamiento: number, alto: number) {
  const desde = Math.max(0, Math.floor(desplazamiento / ALTO_FILA) - MARGEN_FILAS);
  const hasta = Math.min(
    total,
    Math.ceil((desplazamiento + Math.max(0, alto - ALTO_CABECERA)) / ALTO_FILA) + MARGEN_FILAS,
  );
  return { desde, hasta: Math.max(desde, hasta) };
}

/** Primera y última fila que se ven de verdad (base 1) para «Filas a–b de n»; `null` sin filas. */
export function filasVisibles(total: number, desplazamiento: number, alto: number) {
  if (total === 0) return null;
  const primera = Math.min(total, Math.floor(desplazamiento / ALTO_FILA) + 1);
  const ultima = Math.min(
    total,
    Math.max(primera, Math.floor((desplazamiento + Math.max(0, alto - ALTO_CABECERA)) / ALTO_FILA)),
  );
  return { primera, ultima };
}

/** El desplazamiento que deja a la vista la fila `indice` moviendo lo mínimo (o centrándola si `centrar`). */
export function desplazamientoPara(
  indice: number,
  desplazamiento: number,
  alto: number,
  centrar = false,
): number {
  const visible = Math.max(ALTO_FILA, alto - ALTO_CABECERA);
  if (centrar) return Math.max(0, indice * ALTO_FILA - Math.floor((visible - ALTO_FILA) / 2));
  if (indice * ALTO_FILA < desplazamiento) return indice * ALTO_FILA;
  if ((indice + 1) * ALTO_FILA > desplazamiento + visible)
    return (indice + 1) * ALTO_FILA - visible;
  return desplazamiento;
}

/**
 * La fila que se selecciona al pulsar `tecla` con la fila `actual` (`-1` = ninguna) o `null` si la
 * tecla no mueve la selección. Sin selección, las flechas y las páginas parten de la primera fila.
 */
export function moverSeleccion(
  tecla: string,
  actual: number,
  total: number,
  porPagina: number,
): number | null {
  if (total === 0) return null;
  const base = Math.max(0, actual);
  switch (tecla) {
    case "ArrowDown":
      return Math.min(total - 1, actual + 1);
    case "ArrowUp":
      return Math.max(0, actual < 0 ? 0 : actual - 1);
    case "PageDown":
      return Math.min(total - 1, base + Math.max(1, porPagina));
    case "PageUp":
      return Math.max(0, base - Math.max(1, porPagina));
    case "Home":
      return 0;
    case "End":
      return total - 1;
    default:
      return null;
  }
}

/** `2381` → «2.381» (el formato de `es-ES` no agrupa los miles de cuatro cifras). */
export const miles = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
