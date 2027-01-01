import {
  type Decision,
  type Funcion,
  type Respuesta,
  type ResultadoFuncion,
  sePregunto,
} from "../shared/catalogo";

export type EstadoFiltro = "todas" | "pend" | "resp" | Decision;
export type FiltroFunciones = { estado: EstadoFiltro; area: string; texto: string };

/** Minúsculas y sin tildes, como la búsqueda del formulario original. */
export const sinTildes = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const decisionDe = (respuestas: Record<string, Respuesta>, id: string) =>
  respuestas[id]?.decision ?? null;

/** Las funciones que cumplen el estado, el área y el texto (código, nombre, descripción o lugar). */
export function filtrarFunciones(
  funciones: Funcion[],
  respuestas: Record<string, Respuesta>,
  { estado, area, texto }: FiltroFunciones,
): Funcion[] {
  const buscado = sinTildes(texto.trim());
  return funciones.filter((f) => {
    const d = decisionDe(respuestas, f.id);
    const cumpleEstado =
      estado === "todas" ||
      (estado === "pend" ? !d && sePregunto(f) : estado === "resp" ? !!d : d === estado);
    if (!cumpleEstado) return false;
    if (area && f.area !== area) return false;
    return (
      !buscado || sinTildes(`${f.id} ${f.nombre} ${f.descripcion} ${f.donde}`).includes(buscado)
    );
  });
}

export type Avance = { respondidas: number; total: number };

/** Respondida = con decisión; un comentario solo no cuenta. */
export function progreso(funciones: Funcion[], respuestas: Record<string, Respuesta>) {
  const preguntadas = funciones.filter(sePregunto);
  const respondidas = preguntadas.filter((f) => decisionDe(respuestas, f.id)).length;
  const total = preguntadas.length;
  return { respondidas, total, porcentaje: total ? Math.round((100 * respondidas) / total) : 0 };
}

export function progresoPorArea(
  funciones: Funcion[],
  respuestas: Record<string, Respuesta>,
): Record<string, Avance> {
  const porArea: Record<string, Avance> = {};
  for (const f of funciones.filter(sePregunto)) {
    const previo = porArea[f.area] ?? { respondidas: 0, total: 0 };
    porArea[f.area] = {
      respondidas: previo.respondidas + (decisionDe(respuestas, f.id) ? 1 : 0),
      total: previo.total + 1,
    };
  }
  return porArea;
}

const NOTAS_USO: Record<Funcion["uso"], string | null> = {
  normal: null,
  escaso: "Nota del equipo técnico: parece utilizarse poco o sólo en situaciones concretas.",
  sin_uso:
    "Nota del equipo técnico: no hemos encontrado ninguna forma de usar esta función hoy o parece no funcionar.",
};
export const notaDeUso = (uso: Funcion["uso"]) => NOTAS_USO[uso];

/** Discrepan cuando unas personas dicen «se queda» y otras «se depreca». */
export const hayDiscrepancia = (r: Pick<ResultadoFuncion, "queda" | "depreca">) =>
  r.queda > 0 && r.depreca > 0;

/** Cada resultado con su función, filtrado por área y, si se pide, solo las que discrepan. */
export function filtrarResultados(
  funciones: Funcion[],
  resultados: ResultadoFuncion[],
  { area, soloDiscrepancias }: { area: string; soloDiscrepancias: boolean },
): { funcion: Funcion; resultado: ResultadoFuncion }[] {
  const porId = new Map(funciones.map((f) => [f.id, f]));
  return resultados.flatMap((resultado) => {
    const funcion = porId.get(resultado.id);
    if (!funcion) return [];
    if (area && funcion.area !== area) return [];
    if (soloDiscrepancias && !hayDiscrepancia(resultado)) return [];
    return [{ funcion, resultado }];
  });
}
