import type { Me } from "../../shared/me";
import { type ConsultaSolicitudes, consultaSolicitudesSchema } from "../../shared/solicitudes";

export const POR_PAGINA = 25;

/** What the list shows, kept in the URL with the same names as the API. */
export type Filtros = Omit<ConsultaSolicitudes, "porPagina">;

const DEL_TECNICO = ["q", "soloPendientes", "pagina"] as const;
const TODOS = [
  ...DEL_TECNICO,
  "soloMias",
  "tipo",
  "estado",
  "responsableTecnico",
  "responsableCalidad",
  "suministrador",
] as const;

/**
 * Filters of the URL. An invalid value is dropped instead of breaking a shared link. The Técnico has no
 * controls for the advanced ones, so there they would filter without being seen.
 */
export function leerFiltros(params: URLSearchParams, rol: Me["rol"]): Filtros {
  const validos = (rol === "tecnico" ? DEL_TECNICO : TODOS).flatMap((campo) => {
    const valor = params.get(campo)?.trim();
    const valido = valor && consultaSolicitudesSchema.shape[campo].safeParse(valor).success;
    return valido ? [[campo, valor]] : [];
  });
  const { porPagina, ...filtros } = consultaSolicitudesSchema.parse(Object.fromEntries(validos));
  return filtros.soloPendientes ? { ...filtros, estado: undefined } : filtros;
}

/** Only what filters. «Solo pendientes» replaces the state, as in `frmBuscarSolicitudes` (`chkSoloPendientes_Click`). */
export function escribirFiltros(filtros: Filtros): URLSearchParams {
  const params = new URLSearchParams();
  for (const [campo, valor] of Object.entries(filtros)) {
    const anulado = campo === "estado" && filtros.soloPendientes;
    const texto = valor ? String(valor) : "";
    if (texto && !anulado && !(campo === "pagina" && valor === 1)) params.set(campo, texto);
  }
  params.sort();
  return params;
}

export const numeroDeFiltros = (filtros: Filtros): number =>
  escribirFiltros({ ...filtros, pagina: 1 }).size;

export function rutaSolicitudes(filtros: Filtros): string {
  const params = escribirFiltros(filtros);
  params.set("porPagina", String(POR_PAGINA));
  return `/api/solicitudes?${params}`;
}

/** The whole list, without its page. */
export const rutaExcelSolicitudes = (filtros: Filtros): string =>
  `/api/solicitudes/exportar.xlsx?${escribirFiltros({ ...filtros, pagina: 1 })}`;

export const numeroDePaginas = (total: number): number =>
  Math.max(1, Math.ceil(total / POR_PAGINA));
