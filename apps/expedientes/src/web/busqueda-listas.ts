import type { NodoBusqueda } from "../shared/busqueda";

/**
 * Las tres listas del formulario del legacy (`FormExpedientesGestion`): AM e individuales, Lotes y
 * Basados, y su sincronía al pulsar una fila. Todo puro; el componente solo pinta.
 */
export type Lista = "am" | "lo" | "ba";
export const LISTAS: readonly Lista[] = ["am", "lo", "ba"];

/** El Nº Exp o, si el expediente no tiene, su id (como «Seleccionado» en la Búsqueda Simplificada). */
export const codigoDe = (n: NodoBusqueda): string => n.codigo ?? `id ${n.id}`;

/** Filas resaltadas en cada lista; las que el legacy reconstruye al pulsar pierden la suya. */
export type Seleccion = { am: number | null; lo: number | null; ba: number | null };

/**
 * Estado de las tres listas como lo deja el legacy: cada pulsación reemplaza el contenido de algunas
 * listas y deja las demás como estaban (no se rellenan al pulsar otra fila). `null` = lo que dio la búsqueda.
 */
export type Estado = {
  am: NodoBusqueda[] | null;
  lo: NodoBusqueda[] | null;
  ba: NodoBusqueda[] | null;
  /** Solo los títulos que el legacy ha cambiado; el resto son los de `ReestablecerTitulosListas`. */
  titulos: Partial<Record<Lista, string>>;
  /** Lotes muestra el lote de un basado, con el nemotécnico calculado. */
  loCalculado: boolean;
  sel: Seleccion;
  /** `IDSeleccionado`: el último elemento pulsado en cualquiera de las listas. */
  ultimo: number | null;
};

export const ESTADO_INICIAL: Estado = {
  am: null,
  lo: null,
  ba: null,
  titulos: {},
  loCalculado: false,
  sel: { am: null, lo: null, ba: null },
  ultimo: null,
};

export type Vistas = {
  am: NodoBusqueda[];
  lo: NodoBusqueda[];
  ba: NodoBusqueda[];
  titulos: Record<Lista, string>;
  loCalculado: boolean;
  /** Filas en la ruta del elemento seleccionado sin haberse pulsado ellas mismas. */
  contexto: ReadonlySet<number>;
};

/** Los títulos con que abre el formulario (`ReestablecerTitulosListas`). */
const TITULOS: Record<Lista, string> = {
  am: "Acuerdos Marco y los Expedientes individuales",
  lo: "Lotes",
  ba: "Basados",
};

/** Lo que se pulsa: la fila, sus nodos conocidos y sus hijos directos sin filtrar por los criterios. */
export type Contexto = {
  conocidos: ReadonlyMap<number, NodoBusqueda>;
  hijos: readonly NodoBusqueda[];
};

/**
 * Efecto de pulsar una fila (`ListaAMEIndividual_Click`, `ListaLotes_Click`, `ListaBasados_Click`):
 * - AM: Lotes y Basados pasan a ser sus hijos directos (todos, coincidan o no con los criterios).
 * - Lote: Basados pasa a ser sus hijos. Si su AM no es el pulsado, AM queda solo con su AM padre
 *   (el legacy compara por error contra la columna Tipo y estrecha siempre; aquí solo cuando hace falta).
 * - Basado: Lotes queda con su lote padre y AM con su AM (el padre directo o, si cuelga de un lote,
 *   el AM del lote; el legacy deja AM vacía en ese caso, `ExpedienteCompleto.cls:239`: defecto).
 */
export function pulsar(
  e: Estado,
  lista: Lista,
  n: NodoBusqueda,
  { conocidos, hijos }: Contexto,
): Estado {
  const padre = n.padre === null ? undefined : conocidos.get(n.padre);
  if (lista === "am") {
    return {
      ...e,
      lo: hijos.filter((h) => h.tipo === "L"),
      ba: hijos.filter((h) => h.tipo === "B"),
      titulos: {
        ...e.titulos,
        lo: `Lotes del Acuerdo Marco: ${codigoDe(n)}`,
        ba: `Basados del Acuerdo Marco: ${codigoDe(n)}`,
      },
      loCalculado: false,
      sel: { am: n.id, lo: null, ba: null },
      ultimo: n.id,
    };
  }
  if (lista === "lo") {
    const mismo = e.sel.am !== null && n.padre === e.sel.am;
    const titulos = { ...e.titulos, ba: `Basados del Lote: ${n.ordinal ?? ""}` };
    if (!mismo) titulos.am = `Acuerdo Marco del Lote: ${n.ordinal ?? ""}`;
    return {
      ...e,
      am: mismo ? e.am : padre?.tipo === "AM" ? [padre] : [],
      ba: hijos.filter((h) => h.tipo === "B"),
      titulos,
      sel: { am: mismo ? e.sel.am : null, lo: n.id, ba: null },
      ultimo: n.id,
    };
  }
  const abuelo =
    padre?.tipo === "L" && padre.padre !== null ? conocidos.get(padre.padre) : undefined;
  const am = padre?.tipo === "AM" ? padre : abuelo?.tipo === "AM" ? abuelo : undefined;
  const titulos = { ...e.titulos, lo: `Lotes del CB: ${codigoDe(n)}` };
  if (am) titulos.am = `Acuerdo Marco del CB: ${codigoDe(n)}`;
  return {
    ...e,
    am: am ? [am] : [],
    lo: padre?.tipo === "L" ? [padre] : [],
    titulos,
    loCalculado: true,
    sel: { am: null, lo: null, ba: n.id },
    ultimo: n.id,
  };
}

/** El estado vale solo para los criterios con los que se hizo: al cambiarlos se vuelve al inicial. */
export function estadoPara(
  guardado: { para: string; estado: Estado } | null,
  criterios: string,
): Estado {
  return guardado && guardado.para === criterios ? guardado.estado : ESTADO_INICIAL;
}

/** Ruta AM › Lote › Basado hasta un nodo (vacía si no se conoce). */
export function rutaDe(conocidos: ReadonlyMap<number, NodoBusqueda>, id: number): NodoBusqueda[] {
  const ruta: NodoBusqueda[] = [];
  const vistos = new Set<number>();
  let n = conocidos.get(id);
  while (n && !vistos.has(n.id)) {
    vistos.add(n.id);
    ruta.unshift(n);
    n = n.padre === null ? undefined : conocidos.get(n.padre);
  }
  return ruta;
}

/** Las filas de cada lista, con sus títulos, para un estado sobre el resultado de la búsqueda. */
export function vistasDe(nodos: readonly NodoBusqueda[], e: Estado): Vistas {
  const coinciden = nodos.filter((n) => n.coincide);
  const contexto = new Set<number>();
  if (e.ultimo !== null) {
    const pulsadas = new Set([e.sel.am, e.sel.lo, e.sel.ba]);
    const porId = new Map(nodos.map((n) => [n.id, n]));
    for (const n of rutaDe(porId, e.ultimo)) if (!pulsadas.has(n.id)) contexto.add(n.id);
  }
  return {
    am: e.am ?? coinciden.filter((n) => n.tipo === "AM" || n.tipo === "C"),
    lo: e.lo ?? coinciden.filter((n) => n.tipo === "L"),
    ba: e.ba ?? coinciden.filter((n) => n.tipo === "B"),
    titulos: { ...TITULOS, ...e.titulos },
    loCalculado: e.loCalculado,
    contexto,
  };
}

/** Contadores AMS / LOTES / CBS: lo que cada lista muestra ahora; TOT es la suma. */
export function totales(v: Pick<Vistas, Lista>) {
  const [am, lo, ba] = [v.am.length, v.lo.length, v.ba.length];
  return { am, lo, ba, total: am + lo + ba };
}

/**
 * Nemotécnico como lo muestra el legacy, cortado en el primer «_»: el propio en las listas y, en el lote
 * que deja un basado, el calculado (`NemotecnicoCalculado`: el del padre si el Nº del lote es numérico).
 */
export function nemotecnicoDe(
  nodo: NodoBusqueda,
  conocidos: ReadonlyMap<number, NodoBusqueda>,
  calculado: boolean,
): string {
  const padre = nodo.padre === null ? undefined : conocidos.get(nodo.padre);
  const completo =
    calculado && nodo.tipo === "L" && padre
      ? /^\s*-?\d+([.,]\d+)?\s*$/.test(nodo.ordinal ?? "")
        ? padre.nemotecnico
        : ""
      : nodo.nemotecnico;
  return (completo ?? "").split("_")[0] ?? "";
}

export type ClaveColumna =
  | "tipo"
  | "nemotecnico"
  | "codigo"
  | "numero"
  | "ejercito"
  | "contratista"
  | "titulo"
  | "estado"
  | "inicio"
  | "fin";
/** `extra`: columna del diseño que solo aparece cuando la lista es lo bastante ancha. */
export type Columna = { clave: ClaveColumna; extra: boolean };

/** Columnas del legacy de cada lista (`.form.txt:6025, 6155, 6313`); con «Mostrar estado» = No, Estado pasa a FInicial y FFinal. */
export function columnasDe(lista: Lista, mostrarEstado: boolean): Columna[] {
  const base = (...claves: ClaveColumna[]): Columna[] =>
    claves.map((clave) => ({ clave, extra: false }));
  const extra = (clave: ClaveColumna): Columna => ({ clave, extra: true });
  const estado = mostrarEstado ? base("estado") : base("inicio", "fin");
  if (lista === "am")
    return [...base("tipo", "nemotecnico", "codigo"), extra("contratista"), ...estado];
  if (lista === "lo") return [...base("numero", "nemotecnico"), extra("titulo"), ...estado];
  return [...base("codigo", "ejercito", "numero"), extra("titulo"), ...estado];
}
