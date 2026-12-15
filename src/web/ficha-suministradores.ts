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
