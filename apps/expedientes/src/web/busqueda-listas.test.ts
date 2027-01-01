import { describe, expect, it } from "vitest";
import type { NodoBusqueda } from "../shared/busqueda";
import {
  columnasDe,
  ESTADO_INICIAL,
  estadoPara,
  nemotecnicoDe,
  pulsar,
  rutaDe,
  totales,
  vistasDe,
} from "./busqueda-listas";

const nodo = (
  id: number,
  tipo: NodoBusqueda["tipo"],
  padre: number | null,
  extra: Partial<NodoBusqueda> = {},
): NodoBusqueda => ({
  id,
  padre,
  tipo,
  codigo: `EXP-${id}`,
  titulo: `Expediente ${id}`,
  nemotecnico: `NEM${id}`,
  ordinal: null,
  estado: "Ejecución",
  organo: null,
  ejercito: null,
  inicio: null,
  fin: null,
  contratista: null,
  coincide: true,
  ...extra,
});

// Lo que devuelve la búsqueda: AM 1 ▸ lotes 11, 12 ▸ basado 111 (de 11); basado 112 colgado del AM;
// AM 2 ▸ lote 21 ▸ basado 211; individual 3; AM 4 (contexto, no coincide) ▸ lote 41 ▸ basado 411.
const nodos = [
  nodo(1, "AM", null),
  nodo(11, "L", 1, { ordinal: "01" }),
  nodo(111, "B", 11, { ordinal: "01", ejercito: "ET" }),
  nodo(12, "L", 1, { ordinal: "02" }),
  nodo(112, "B", 1, { ordinal: "02" }),
  nodo(2, "AM", null),
  nodo(21, "L", 2, { ordinal: "01" }),
  nodo(211, "B", 21, { ordinal: "01" }),
  nodo(3, "C", null),
  nodo(4, "AM", null, { coincide: false }),
  nodo(41, "L", 4, { ordinal: "01" }),
  nodo(411, "B", 41, { ordinal: "01" }),
];
// Hijos directos que ve el legacy al pulsar, sin filtrar por los criterios (13 y 113 no coinciden).
const hijosDe: Record<number, NodoBusqueda[]> = {
  1: [
    nodo(11, "L", 1, { ordinal: "01" }),
    nodo(12, "L", 1, { ordinal: "02" }),
    nodo(13, "L", 1, { ordinal: "03", coincide: false }),
    nodo(112, "B", 1, { ordinal: "02" }),
  ],
  11: [
    nodo(111, "B", 11, { ordinal: "01", ejercito: "ET" }),
    nodo(113, "B", 11, { ordinal: "02", coincide: false }),
  ],
  41: [nodo(411, "B", 41, { ordinal: "01" })],
};
const conocidos = new Map(nodos.map((n) => [n.id, n]));
const por = (id: number) => conocidos.get(id) as NodoBusqueda;
const pulsa = (
  estado: typeof ESTADO_INICIAL,
  lista: "am" | "lo" | "ba",
  id: number,
  desconocidos: NodoBusqueda[] = [],
) => {
  const mapa = new Map(conocidos);
  for (const n of desconocidos) mapa.set(n.id, n);
  const n = mapa.get(id) as NodoBusqueda;
  return pulsar(estado, lista, n, { conocidos: mapa, hijos: hijosDe[id] ?? [] });
};
const ids = (xs: NodoBusqueda[]) => xs.map((n) => n.id);
const ver = (e: typeof ESTADO_INICIAL) => vistasDe(nodos, e);

describe("estado inicial (una búsqueda)", () => {
  it("cada lista muestra lo que coincide y los títulos del legacy", () => {
    const v = ver(ESTADO_INICIAL);
    expect(ids(v.am)).toEqual([1, 2, 3]);
    expect(ids(v.lo)).toEqual([11, 12, 21, 41]);
    expect(ids(v.ba)).toEqual([111, 112, 211, 411]);
    expect(v.titulos).toEqual({
      am: "Acuerdos Marco y los Expedientes individuales",
      lo: "Lotes",
      ba: "Basados",
    });
    expect(v.contexto.size).toBe(0);
  });
});

describe("pulsar un AM", () => {
  const e = pulsa(ESTADO_INICIAL, "am", 1);
  const v = ver(e);
  it("Lotes y Basados salen de sus hijos directos, estén o no en los criterios", () => {
    expect(ids(v.lo)).toEqual([11, 12, 13]);
    expect(ids(v.ba)).toEqual([112]);
  });
  it("la lista de AM no cambia y los títulos son los del legacy", () => {
    expect(ids(v.am)).toEqual([1, 2, 3]);
    expect(v.titulos.lo).toBe("Lotes del Acuerdo Marco: EXP-1");
    expect(v.titulos.ba).toBe("Basados del Acuerdo Marco: EXP-1");
    expect(e.sel).toEqual({ am: 1, lo: null, ba: null });
    expect(e.ultimo).toBe(1);
  });
  it("sin Nº Exp, los títulos lo nombran por su id", () => {
    const sinCodigo = nodo(6, "AM", null, { codigo: null });
    expect(pulsa(ESTADO_INICIAL, "am", 6, [sinCodigo]).titulos).toEqual({
      lo: "Lotes del Acuerdo Marco: id 6",
      ba: "Basados del Acuerdo Marco: id 6",
    });
  });
  it("volver a pulsarlo repite el efecto, no lo deselecciona", () => {
    expect(pulsa(e, "am", 1)).toEqual(e);
  });
});

describe("pulsar un lote", () => {
  it("con su AM ya pulsado, solo cambian los Basados (sus hijos directos)", () => {
    const e = pulsa(pulsa(ESTADO_INICIAL, "am", 1), "lo", 11);
    const v = ver(e);
    expect(ids(v.am)).toEqual([1, 2, 3]);
    expect(ids(v.lo)).toEqual([11, 12, 13]);
    expect(ids(v.ba)).toEqual([111, 113]);
    expect(v.titulos.ba).toBe("Basados del Lote: 01");
    expect(v.titulos.am).toBe("Acuerdos Marco y los Expedientes individuales");
    expect(e.sel).toEqual({ am: 1, lo: 11, ba: null });
  });

  it("sin su AM pulsado, la lista de AM queda solo con el padre del lote", () => {
    const e = pulsa(ESTADO_INICIAL, "lo", 11);
    const v = ver(e);
    expect(ids(v.am)).toEqual([1]);
    expect(v.titulos.am).toBe("Acuerdo Marco del Lote: 01");
    expect(ids(v.lo)).toEqual([11, 12, 21, 41]);
    expect(ids(v.ba)).toEqual([111, 113]);
    expect(v.titulos.ba).toBe("Basados del Lote: 01");
    expect(e.sel).toEqual({ am: null, lo: 11, ba: null });
    expect([...v.contexto]).toEqual([1]);
  });

  it("el padre se localiza por idexpedientepadre aunque no cumpla los criterios", () => {
    const v = ver(pulsa(ESTADO_INICIAL, "lo", 41));
    expect(ids(v.am)).toEqual([4]);
  });

  it("un lote cuyo padre no es un AM deja la lista de AM vacía", () => {
    const raro = nodo(51, "L", 3, { ordinal: "09" });
    const e = pulsa(ESTADO_INICIAL, "lo", 51, [raro]);
    expect(ids(vistasDe([...nodos, raro], e).am)).toEqual([]);
  });
});

describe("pulsar un basado", () => {
  it("de un AM: Lotes queda vacío, AM solo con su AM y Basados no cambia", () => {
    const e = pulsa(ESTADO_INICIAL, "ba", 112);
    const v = ver(e);
    expect(ids(v.am)).toEqual([1]);
    expect(ids(v.lo)).toEqual([]);
    expect(ids(v.ba)).toEqual([111, 112, 211, 411]);
    expect(v.titulos.am).toBe("Acuerdo Marco del CB: EXP-112");
    expect(v.titulos.lo).toBe("Lotes del CB: EXP-112");
    expect(e.sel).toEqual({ am: null, lo: null, ba: 112 });
  });

  it("de un lote: Lotes queda solo con su lote y AM con el AM del lote (el legacy la deja vacía: defecto)", () => {
    const e = pulsa(ESTADO_INICIAL, "ba", 111);
    const v = ver(e);
    expect(ids(v.lo)).toEqual([11]);
    expect(v.loCalculado).toBe(true);
    expect(ids(v.am)).toEqual([1]);
    expect(v.titulos.am).toBe("Acuerdo Marco del CB: EXP-111");
    expect(v.titulos.lo).toBe("Lotes del CB: EXP-111");
  });

  it("las listas estrechadas no se rellenan al pulsar luego un AM", () => {
    const e = pulsa(pulsa(ESTADO_INICIAL, "ba", 112), "am", 1);
    const v = ver(e);
    expect(ids(v.am)).toEqual([1]);
    expect(ids(v.lo)).toEqual([11, 12, 13]);
    expect(v.loCalculado).toBe(false);
    expect(e.sel).toEqual({ am: 1, lo: null, ba: null });
  });
});

describe("totales", () => {
  it("cuentan lo que muestra cada lista y TOT es la suma", () => {
    expect(totales(ver(ESTADO_INICIAL))).toEqual({ am: 3, lo: 4, ba: 4, total: 11 });
    expect(totales(ver(pulsa(ESTADO_INICIAL, "am", 1)))).toEqual({
      am: 3,
      lo: 3,
      ba: 1,
      total: 7,
    });
    expect(totales(ver(pulsa(ESTADO_INICIAL, "ba", 112)))).toEqual({
      am: 1,
      lo: 0,
      ba: 4,
      total: 5,
    });
  });
});

describe("elemento seleccionado", () => {
  it("es el último pulsado, y la ruta va de AM a lote y a basado", () => {
    expect(ESTADO_INICIAL.ultimo).toBeNull();
    expect(pulsa(pulsa(ESTADO_INICIAL, "am", 1), "lo", 11).ultimo).toBe(11);
    expect(pulsa(ESTADO_INICIAL, "ba", 211).ultimo).toBe(211);
    expect(rutaDe(conocidos, 111).map((n) => [n.id, n.tipo])).toEqual([
      [1, "AM"],
      [11, "L"],
      [111, "B"],
    ]);
    expect(rutaDe(conocidos, 112).map((n) => n.id)).toEqual([1, 112]);
    expect(rutaDe(conocidos, 3).map((n) => n.id)).toEqual([3]);
    expect(rutaDe(conocidos, 999)).toEqual([]);
  });

  it("se limpia al cambiar los criterios", () => {
    const guardado = { para: "ambito=DEFENSA", estado: pulsa(ESTADO_INICIAL, "am", 1) };
    expect(estadoPara(guardado, "ambito=DEFENSA")).toBe(guardado.estado);
    expect(estadoPara(guardado, "ambito=HPS")).toBe(ESTADO_INICIAL);
    expect(estadoPara(null, "ambito=HPS")).toBe(ESTADO_INICIAL);
  });
});

describe("columnas del legacy", () => {
  const claves = (lista: "am" | "lo" | "ba", estado: boolean) =>
    columnasDe(lista, estado)
      .filter((c) => !c.extra)
      .map((c) => c.clave);

  it("AM e individuales: Tipo, Nemotécnico, NºExp y Estado", () => {
    expect(claves("am", true)).toEqual(["tipo", "nemotecnico", "codigo", "estado"]);
  });
  it("Lotes: Nº, Nemotécnico y Estado", () => {
    expect(claves("lo", true)).toEqual(["numero", "nemotecnico", "estado"]);
  });
  it("Basados: NºExp, Ejército, Nº y Estado", () => {
    expect(claves("ba", true)).toEqual(["codigo", "ejercito", "numero", "estado"]);
  });
  it("sin «Mostrar estado», Estado se sustituye por FInicial y FFinal", () => {
    expect(claves("am", false)).toEqual(["tipo", "nemotecnico", "codigo", "inicio", "fin"]);
    expect(claves("lo", false)).toEqual(["numero", "nemotecnico", "inicio", "fin"]);
    expect(claves("ba", false)).toEqual(["codigo", "ejercito", "numero", "inicio", "fin"]);
  });
});

describe("nemotecnicoDe", () => {
  it("en las listas muestra el propio, cortado en el primer guion bajo", () => {
    expect(nemotecnicoDe(por(11), conocidos, false)).toBe("NEM11");
    expect(nemotecnicoDe(nodo(5, "C", null, { nemotecnico: null }), conocidos, false)).toBe("");
    expect(nemotecnicoDe(nodo(5, "L", 1, { nemotecnico: "A_L01" }), conocidos, false)).toBe("A");
  });
  it("el lote que deja un basado muestra el calculado: el del padre si su Nº es numérico", () => {
    expect(nemotecnicoDe(por(11), conocidos, true)).toBe("NEM1");
    expect(nemotecnicoDe(nodo(5, "L", 1, { ordinal: "x" }), conocidos, true)).toBe("");
    expect(nemotecnicoDe(nodo(5, "L", 1, { ordinal: "01" }), new Map(), true)).toBe("NEM5");
  });
});
