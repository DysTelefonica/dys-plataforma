import { z } from "zod";
import { type ConsultaPeticiones, consultaPeticionesSchema } from "../../shared/peticiones";
import { POR_PAGINA } from "../solicitudes/filtros";

/** What the list shows, kept in the URL with the same names as the API. */
export type Filtros = Omit<ConsultaPeticiones, "porPagina">;

/** Texts of `PeticionSubBuscadorServicio.cls:91-92` at 26be0a2. */
export const VINCULACIONES = [
  { id: "VINCULADA", nombre: "Vinculadas" },
  { id: "PENDIENTE", nombre: "Pendientes" },
];

const { porPagina: _porPagina, ...CAMPOS } = consultaPeticionesSchema.shape;
/** Without the rule of the range: a reversed one is kept and explained, not dropped. */
const filtrosSchema = z.object(CAMPOS);

/** Filters of the URL. An invalid value is dropped instead of breaking a shared link. */
export function leerFiltros(params: URLSearchParams): Filtros {
  const validos = Object.entries(CAMPOS).flatMap(([campo, esquema]) => {
    const valor = params.get(campo)?.trim();
    return valor && esquema.safeParse(valor).success ? [[campo, valor]] : [];
  });
  return filtrosSchema.parse(Object.fromEntries(validos));
}

/** Only what filters. */
export function escribirFiltros(filtros: Filtros): URLSearchParams {
  const params = new URLSearchParams();
  for (const [campo, valor] of Object.entries(filtros)) {
    if (valor && !(campo === "pagina" && valor === 1)) params.set(campo, String(valor));
  }
  params.sort();
  return params;
}

export const numeroDeFiltros = (filtros: Filtros): number =>
  escribirFiltros({ ...filtros, pagina: 1 }).size;

export function rutaPeticiones(filtros: Filtros): string {
  const params = escribirFiltros(filtros);
  params.set("porPagina", String(POR_PAGINA));
  return `/api/peticiones?${params}`;
}

/** The whole list, without its page. */
export const rutaExcelPeticiones = (filtros: Filtros): string =>
  `/api/peticiones/exportar.xlsx?${escribirFiltros({ ...filtros, pagina: 1 })}`;

/** What the server would answer about the dates. `legibles` is false if the browser does not understand one. */
export const avisoDeFechas = (
  { fechaDesde, fechaHasta }: Filtros,
  legibles: boolean,
): string | undefined =>
  consultaPeticionesSchema.safeParse({ fechaDesde: legibles ? fechaDesde : "?", fechaHasta }).error
    ?.issues[0]?.message;
