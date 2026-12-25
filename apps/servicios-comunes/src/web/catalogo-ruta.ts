export type RutaCatalogo = { clave: string | null; resultados: boolean };

/**
 * Qué pantalla pide la dirección: el tablero (`null`) o el catálogo, con su aplicación si la lleva. La web cuelga
 * de una base (`/desarrollo/`); el catálogo está en `catalogo`, `catalogo/<clave>` y `catalogo/<clave>/resultados`.
 */
export function leerRuta(
  camino: string,
  base: string = import.meta.env.BASE_URL,
): RutaCatalogo | null {
  if (!camino.startsWith(base)) return null;
  const encaja = /^catalogo(?:\/([a-z][a-z0-9-]*)(\/resultados)?)?\/?$/.exec(
    camino.slice(base.length),
  );
  return encaja ? { clave: encaja[1] ?? null, resultados: encaja[2] !== undefined } : null;
}

export const rutaCatalogo = (clave: string, base: string = import.meta.env.BASE_URL): string =>
  `${base}catalogo/${clave}`;

export const rutaResultados = (clave: string, base?: string): string =>
  `${rutaCatalogo(clave, base)}/resultados`;
