import type { NodoSuministrador } from "../shared/ficha";

/** Nombre que muestra el legacy: el nemotécnico si lo hay y, si no, el nombre. */
export const nombreVisible = (n: Pick<NodoSuministrador, "nemotecnico" | "nombre">): string =>
  n.nemotecnico?.trim() || n.nombre;

/** Las raíces que son contratistas principales; las demás son participaciones de Telefónica. */
export const principales = (raices: NodoSuministrador[]): NodoSuministrador[] =>
  raices.filter((r) => r.principal);

/** Rol en palabras: una raíz es contratista principal o participación; con padre, suministrador de él. */
export const rolDelNodo = (nodo: NodoSuministrador, padre: NodoSuministrador | null): string => {
  if (padre) return `Suministrador de ${nombreVisible(padre)}`;
  return nodo.principal ? "Contratista principal" : "Participación Telefónica";
};

/** Dos o más contratistas principales forman una UTE (que no tiene fila propia). */
export const etiquetaUte = (
  nodo: NodoSuministrador,
  raices: NodoSuministrador[],
): string | null => {
  const ps = principales(raices);
  if (ps.length < 2 || !nodo.principal) return null;
  return `UTE con: ${ps
    .filter((p) => p !== nodo)
    .map(nombreVisible)
    .join(", ")}`;
};

export const nombreUte = (raices: NodoSuministrador[]): string | null => {
  const ps = principales(raices);
  return ps.length < 2 ? null : `UTE · ${ps.map(nombreVisible).join(" + ")}`;
};

export const contarEmpresas = (nodos: NodoSuministrador[]): number =>
  nodos.reduce((total, n) => total + 1 + contarEmpresas(n.hijos), 0);

export const textoCuenta = (n: number): string => `${n} ${n === 1 ? "empresa" : "empresas"}`;

/** Un sitio del árbol donde se puede colocar una empresa: `idpadre` null = la raíz (contratista principal). */
export type Posicion = {
  idpadre: number | null;
  /** «contratista principal» o «suministrador de X». */
  rol: string;
  etiqueta: string;
  /** En la raíz, con otros contratistas principales: «Formará una UTE con: …». */
  aviso: string | null;
};

type Enlazado = { nodo: NodoSuministrador; padre: number | null };

/** Todos los nodos del árbol en orden de lectura, cada uno con la relación de su padre. */
const aplanar = (nodos: NodoSuministrador[], padre: number | null = null): Enlazado[] =>
  nodos.flatMap((nodo) => [{ nodo, padre }, ...aplanar(nodo.hijos, nodo.id)]);

const idsDe = (nodo: NodoSuministrador): number[] => [nodo.id, ...nodo.hijos.flatMap(idsDe)];

/** Las relaciones de todo el árbol. */
export const idsDelArbol = (raices: NodoSuministrador[]): number[] => raices.flatMap(idsDe);

/** La relación de la que cuelga `nodoId`; null si es raíz o no está. */
export const padreDe = (raices: NodoSuministrador[], nodoId: number): number | null =>
  aplanar(raices).find((t) => t.nodo.id === nodoId)?.padre ?? null;

/** Localiza una relación del árbol junto con su nodo padre (null si es raíz). */
export function buscarNodo(
  raices: NodoSuministrador[],
  nodoId: number,
): { nodo: NodoSuministrador; padre: NodoSuministrador | null } | null {
  const buscar = (
    nodos: NodoSuministrador[],
    padre: NodoSuministrador | null,
  ): { nodo: NodoSuministrador; padre: NodoSuministrador | null } | null => {
    for (const n of nodos) {
      if (n.id === nodoId) return { nodo: n, padre };
      const dentro = buscar(n.hijos, n);
      if (dentro) return dentro;
    }
    return null;
  };
  return buscar(raices, null);
}

/**
 * Posiciones que ofrece el árbol: la raíz y bajo cada nodo, salvo las que no valen. `excluidos` son las
 * relaciones que no pueden ser destino (el nodo que se mueve y sus dependientes); su padre actual
 * tampoco se ofrece. La misma empresa no puede estar dos veces bajo el mismo padre (la regla del
 * legacy, que también aplica el servidor al mover).
 */
function posiciones(
  raices: NodoSuministrador[],
  suministradorId: number,
  excluidos: number[],
  movido: NodoSuministrador | null,
): Posicion[] {
  const todos = aplanar(raices);
  const yaBajo = (padre: number | null) =>
    todos.some(
      (t) => t.padre === padre && t.nodo.suministradorId === suministradorId && t.nodo !== movido,
    );
  const actual = movido ? todos.find((t) => t.nodo === movido)?.padre : undefined;
  const nombres = principales(raices)
    .filter((p) => p !== movido)
    .map(nombreVisible);
  const raiz: Posicion = {
    idpadre: null,
    rol: "contratista principal",
    etiqueta: "Colocar aquí como contratista principal",
    aviso: nombres.length > 0 ? `Formará una UTE con: ${nombres.join(", ")}` : null,
  };
  const bajoNodos = todos
    .filter((t) => !excluidos.includes(t.nodo.id) && t.nodo.id !== actual)
    .map((t): Posicion => {
      const rol = `suministrador de ${nombreVisible(t.nodo)}`;
      return { idpadre: t.nodo.id, rol, etiqueta: `Colocar aquí como ${rol}`, aviso: null };
    })
    .filter((p) => !yaBajo(p.idpadre));
  // Una participación de Telefónica ya es raíz, pero moverla a la raíz la hace contratista principal (L10).
  const raizValida = !yaBajo(null) && (!movido || actual !== null || !movido.principal);
  return raizValida ? [raiz, ...bajoNodos] : bajoNodos;
}

/** Dónde puede colocarse la empresa `suministradorId` al añadirla al expediente. */
export const posicionesParaAnadir = (
  raices: NodoSuministrador[],
  suministradorId: number,
): Posicion[] => posiciones(raices, suministradorId, [], null);

/** Dónde puede moverse la relación `nodoId`: ni sobre sí misma ni sobre sus dependientes ni donde ya está. */
export function posicionesParaMover(raices: NodoSuministrador[], nodoId: number): Posicion[] {
  const movido = aplanar(raices).find((t) => t.nodo.id === nodoId)?.nodo;
  if (!movido) return [];
  return posiciones(raices, movido.suministradorId, idsDe(movido), movido);
}

/** Como el legacy, un nodo con suministradores no se quita (aunque una raíz sin ellos sí). */
export const puedeQuitar = (nodo: NodoSuministrador): boolean => nodo.hijos.length === 0;

export const DEPENDENCIAS = "Tiene dependencias: mueva o quite antes sus suministradores.";

export type AccionDestino =
  | { tipo: "anadir"; empresaId: number }
  | { tipo: "mover"; nodoId: number };

export type EvaluacionDestino =
  | { valido: true; posicion: Posicion; etiquetaSuelta: string }
  | { valido: false; motivo: string };

/** Evalúa si soltar una empresa o un nodo sobre `idpadre` (null = Órgano) es válido y devuelve la insignia o el motivo. */
export function evaluarDestino(
  raices: NodoSuministrador[],
  accion: AccionDestino,
  idpadre: number | null,
): EvaluacionDestino {
  const permitidas =
    accion.tipo === "anadir"
      ? posicionesParaAnadir(raices, accion.empresaId)
      : posicionesParaMover(raices, accion.nodoId);
  const posicion = permitidas.find((p) => p.idpadre === idpadre);
  if (posicion) {
    const etiquetaSuelta =
      posicion.idpadre === null && posicion.aviso
        ? posicion.aviso.replace(/^Formará una UTE con:\s*/, "Formará UTE con ")
        : `Soltar como ${posicion.rol}`;
    return { valido: true, posicion, etiquetaSuelta };
  }
  if (accion.tipo === "anadir") {
    return { valido: false, motivo: "Ya existe en este nivel" };
  }
  const todos = aplanar(raices);
  const actual = todos.find((t) => t.nodo.id === accion.nodoId);
  if (!actual) return { valido: false, motivo: "No se ha encontrado la empresa" };
  if (idpadre !== null && idsDe(actual.nodo).includes(idpadre)) {
    return { valido: false, motivo: "No puede depender de sí misma" };
  }
  if (actual.padre === idpadre && (idpadre !== null || actual.nodo.principal)) {
    return { valido: false, motivo: "Ya está en este nivel" };
  }
  return { valido: false, motivo: "Ya existe en este nivel" };
}
