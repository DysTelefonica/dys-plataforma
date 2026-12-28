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

/** Lo que se anuncia y se ve bajo el campo de búsqueda al cambiar los resultados. */
export function anuncioDeResultados(total: number, texto: string): string {
  const buscado = texto.trim();
  if (buscado === "") return total === 1 ? "1 persona." : `${total} personas.`;
  if (total === 0) return `Ninguna persona coincide con «${buscado}».`;
  return total === 1 ? "1 persona encontrada." : `${total} personas encontradas.`;
}
