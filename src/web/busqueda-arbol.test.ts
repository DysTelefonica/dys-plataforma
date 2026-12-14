import { describe, expect, it } from "vitest";
import type { NodoBusqueda } from "../shared/busqueda";
import { abiertosPorDefecto, construirArbol, idsConHijos, resumenHijos } from "./busqueda-arbol";

const nodo = (
  id: number,
  tipo: NodoBusqueda["tipo"],
  padre: number | null,
  coincide = true,
): NodoBusqueda => ({
  id,
  padre,
  tipo,
  codigo: `EXP-${id}`,
  titulo: `Expediente ${id}`,
  nemotecnico: null,
  estado: "EnEjecucion",
  organo: null,
  ejercito: null,
  inicio: null,
  fin: null,
  contratista: null,
  coincide,
});

const nodos = [
  nodo(1, "AM", null, false),
  nodo(2, "B", 1), // basado colgado directamente del AM, antes que los lotes en el orden recibido
  nodo(3, "L", 1),
  nodo(4, "L", 1),
  nodo(5, "B", 3),
  nodo(6, "B", 3),
  nodo(7, "C", null),
  nodo(8, "AM", null),
];

describe("construirArbol", () => {
  const arbol = construirArbol(nodos);

  it("separa acuerdos marco de expedientes individuales y conserva el orden", () => {
    expect(arbol.acuerdos.map((n) => n.nodo.id)).toEqual([1, 8]);
    expect(arbol.individuales.map((n) => n.nodo.id)).toEqual([7]);
  });

  it("cuelga lotes y basados por `padre`, con los lotes antes que los basados", () => {
    const [am] = arbol.acuerdos;
    expect(am?.hijos.map((h) => h.nodo.id)).toEqual([3, 4, 2]);
    expect(am?.hijos[0]?.hijos.map((h) => h.nodo.id)).toEqual([5, 6]);
  });

  it("un nodo cuyo padre no viene en los nodos es una raíz", () => {
    const huerfano = construirArbol([nodo(10, "B", 99)]);
    expect(huerfano.individuales.map((n) => n.nodo.id)).toEqual([10]);
  });

  it("sin nodos no hay secciones", () => {
    expect(construirArbol([])).toEqual({ acuerdos: [], individuales: [] });
  });

  it("resume los hijos a cualquier profundidad", () => {
    expect(arbol.acuerdos.map(resumenHijos)).toEqual(["2 lotes · 3 basados", ""]);
    const uno = construirArbol([nodo(1, "AM", null), nodo(2, "L", 1)]);
    expect(uno.acuerdos.map(resumenHijos)).toEqual(["1 lote"]);
  });

  it("abre de partida los nodos de contexto con hijos; «expandir todo» abre todos los que tienen hijos", () => {
    expect([...abiertosPorDefecto(arbol)]).toEqual([1]);
    expect([...idsConHijos(arbol)].sort()).toEqual([1, 3]);
  });
});
