/**
 * Qué pantalla pide la dirección: el tablero (`null`) o el catálogo, con su aplicación si la lleva. La web cuelga
 * de una base (`/desarrollo/`); el catálogo está en `catalogo` y `catalogo/<clave>`.
 */
export function leerRuta(
  camino: string,
  base: string = import.meta.env.BASE_URL,
): { clave: string | null } | null {
  if (!camino.startsWith(base)) return null;
  const encaja = /^catalogo(?:\/([a-z][a-z0-9-]*))?\/?$/.exec(camino.slice(base.length));
  return encaja ? { clave: encaja[1] ?? null } : null;
}

export const rutaCatalogo = (clave: string, base: string = import.meta.env.BASE_URL): string =>
  `${base}catalogo/${clave}`;
