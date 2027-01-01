import { POR_PAGINA } from "../solicitudes/filtros";
import type { Registro } from "./definiciones";

/** What the list shows, with the names of the API, as it is in the URL. */
export type Filtros = Readonly<Record<string, string>>;

type Busqueda = Pick<Registro<never>, "ruta" | "consulta" | "texto">;

/**
 * Filters of the URL. An invalid value is dropped instead of breaking a shared link, except the one that
 * the screen explains: dropping it would list every line, as the Access does (D-CON-58).
 */
export function leerFiltros({ consulta, texto }: Busqueda, params: URLSearchParams): Filtros {
  const leidos = Object.entries(consulta.shape).flatMap(([campo, esquema]) => {
    const valor = params.get(campo);
    if (!valor || campo === "porPagina") return [];
    const seExplica = campo === texto.campo && texto.aviso;
    return seExplica || esquema.safeParse(valor).success ? [[campo, valor]] : [];
  });
  return Object.fromEntries(leidos);
}

/** Only what filters. */
export function escribirFiltros(filtros: Filtros): URLSearchParams {
  const params = new URLSearchParams();
  for (const [campo, valor] of Object.entries(filtros)) {
    if (valor && !(campo === "pagina" && Number(valor) === 1)) params.set(campo, valor);
  }
  params.sort();
  return params;
}

export const hayFiltros = (filtros: Filtros): boolean =>
  escribirFiltros({ ...filtros, pagina: "" }).size > 0;

export function rutaApi({ ruta }: Busqueda, filtros: Filtros): string {
  const params = escribirFiltros(filtros);
  params.set("porPagina", String(POR_PAGINA));
  return `/api${ruta}?${params}`;
}

/** What is wrong with the typed filter, so that the server is not asked. */
export const avisoDe = ({ consulta, texto }: Busqueda, filtros: Filtros): string | undefined =>
  consulta.safeParse(filtros).success ? undefined : texto.aviso;
