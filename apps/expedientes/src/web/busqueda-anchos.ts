/** Peso (en %) de las tres columnas y su reparto con los separadores. */
export type Anchos = readonly [number, number, number];

export const ANCHOS_INICIALES: Anchos = [37, 23, 40];
export const ANCHO_MINIMO = 16;
/** Lo que mueve una pulsación de flecha, en puntos de peso. */
export const PASO = 2;

/** Mueve el separador `i` (0 = AM|Lotes, 1 = Lotes|Basados) hasta donde dejen las columnas mínimas. */
export function moverSeparador(w: Anchos, i: 0 | 1, delta: number): Anchos {
  const [izq, der] = [w[i] ?? 0, w[i + 1] ?? 0];
  const d = Math.min(Math.max(delta, ANCHO_MINIMO - izq), der - ANCHO_MINIMO);
  if (d === 0) return w;
  const siguiente = [...w] as [number, number, number];
  siguiente[i] = izq + d;
  siguiente[i + 1] = der - d;
  return siguiente;
}

export const columnasCss = (w: Anchos) =>
  `minmax(0,${w[0]}fr) 12px minmax(0,${w[1]}fr) 12px minmax(0,${w[2]}fr)`;
