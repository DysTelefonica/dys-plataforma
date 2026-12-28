/** Minúsculas y sin acentos ni diéresis: «Ángela», «ANGELA» y «angela» son lo mismo al buscar. */
export const normalizar = (texto: string): string =>
  texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Las personas cuyo nombre contiene el texto escrito; con el campo vacío, todas, también las desactivadas. El texto
 * se toma tal cual (no es una expresión regular) y sin los espacios de los extremos.
 */
export function filtrarPorNombre<T extends { nombre: string }>(lista: T[], texto: string): T[] {
  const buscado = normalizar(texto.trim());
  if (buscado === "") return lista;
  return lista.filter((p) => normalizar(p.nombre).includes(buscado));
}

/** Lo que se anuncia y se ve bajo el campo de búsqueda: «uno» y «varios» nombran lo que se busca (femenino). */
function anuncio(total: number, texto: string, uno: string, varios: string): string {
  const buscado = texto.trim();
  if (buscado === "") return total === 1 ? `1 ${uno}.` : `${total} ${varios}.`;
  if (total === 0) return `Ninguna ${uno} coincide con «${buscado}».`;
  return total === 1 ? `1 ${uno} encontrada.` : `${total} ${varios} encontradas.`;
}

/** Lo que se anuncia y se ve bajo el campo de búsqueda de personas al cambiar los resultados. */
export const anuncioDeResultados = (total: number, texto: string): string =>
  anuncio(total, texto, "persona", "personas");

/** Lo mismo para la búsqueda de aplicaciones. */
export const anuncioDeAplicaciones = (total: number, texto: string): string =>
  anuncio(total, texto, "aplicación", "aplicaciones");
