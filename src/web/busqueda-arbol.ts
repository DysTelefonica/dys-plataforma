import type { NodoBusqueda } from "../shared/busqueda";

export type NodoArbol = { nodo: NodoBusqueda; hijos: NodoArbol[] };
export type Arbol = { acuerdos: NodoArbol[]; individuales: NodoArbol[] };

const ORDEN_HIJOS = { L: 0, B: 1, AM: 2, C: 3 } as const;

/**
 * El árbol Acuerdo marco ▸ Lote ▸ Basado a partir de `padre`, respetando el orden recibido.
 * Raíz = sin padre (o con un padre que no viene en `nodos`); los AM van a `acuerdos`, el resto a `individuales`.
 */
export function construirArbol(nodos: readonly NodoBusqueda[]): Arbol {
  const porId = new Map<number, NodoArbol>();
  for (const nodo of nodos) porId.set(nodo.id, { nodo, hijos: [] });
  const raices: NodoArbol[] = [];
  for (const nodo of nodos) {
    const actual = porId.get(nodo.id);
    if (!actual) continue;
    const padre = nodo.padre === null || nodo.padre === nodo.id ? undefined : porId.get(nodo.padre);
    if (padre) padre.hijos.push(actual);
    else raices.push(actual);
  }
  // Lotes antes que basados; la ordenación es estable y conserva el orden por código.
  for (const n of porId.values()) {
    n.hijos.sort((a, b) => ORDEN_HIJOS[a.nodo.tipo] - ORDEN_HIJOS[b.nodo.tipo]);
  }
  return {
    acuerdos: raices.filter((r) => r.nodo.tipo === "AM"),
    individuales: raices.filter((r) => r.nodo.tipo !== "AM"),
  };
}

/** Lotes y basados que cuelgan, a cualquier profundidad, de un nodo. */
export function contarDescendientes(n: NodoArbol): { lotes: number; basados: number } {
  let lotes = 0;
  let basados = 0;
  for (const h of n.hijos) {
    if (h.nodo.tipo === "L") lotes++;
    if (h.nodo.tipo === "B") basados++;
    const d = contarDescendientes(h);
    lotes += d.lotes;
    basados += d.basados;
  }
  return { lotes, basados };
}

/** «2 lotes · 5 basados»; vacío si no cuelga ninguno. */
export function resumenHijos(n: NodoArbol): string {
  const { lotes, basados } = contarDescendientes(n);
  const partes: string[] = [];
  if (lotes) partes.push(`${lotes} ${lotes === 1 ? "lote" : "lotes"}`);
  if (basados) partes.push(`${basados} ${basados === 1 ? "basado" : "basados"}`);
  return partes.join(" · ");
}

function recorrer(nodos: NodoArbol[], alVisitar: (n: NodoArbol) => void) {
  for (const n of nodos) {
    alVisitar(n);
    recorrer(n.hijos, alVisitar);
  }
}

/** Los ids con hijos, para «Expandir todo». */
export function idsConHijos(arbol: Arbol): Set<number> {
  const ids = new Set<number>();
  recorrer([...arbol.acuerdos, ...arbol.individuales], (n) => {
    if (n.hijos.length > 0) ids.add(n.nodo.id);
  });
  return ids;
}

/** Abiertos de partida: los nodos de contexto, para que se vea el camino hasta lo que coincide. */
export function abiertosPorDefecto(arbol: Arbol): Set<number> {
  const ids = new Set<number>();
  recorrer([...arbol.acuerdos, ...arbol.individuales], (n) => {
    if (n.hijos.length > 0 && !n.nodo.coincide) ids.add(n.nodo.id);
  });
  return ids;
}
