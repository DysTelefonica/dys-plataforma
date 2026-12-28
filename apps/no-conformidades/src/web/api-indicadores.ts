import { z } from "zod";
import { INDICADORES, type Indicador, type Indicadores, type Periodo } from "../shared/indicadores";
import { fetchFichero, pedir } from "./api";

/* Los indicadores de las no conformidades de proyecto. */

const indicadoresSchema = z.object({
  anio: z.number(),
  semestre: z.union([z.literal(1), z.literal(2)]),
  desde: z.string(),
  hasta: z.string(),
  indicadores: z.array(
    z.object({ clave: z.enum(INDICADORES), titulo: z.string(), total: z.number() }),
  ),
});

/** Lo que se elige en la pantalla. */
export type PeriodoEscrito = { anio: string; semestre: string };

/** Sin periodo, el semestre de hoy. */
export const fetchIndicadores = (periodo: Partial<PeriodoEscrito>, signal?: AbortSignal) =>
  pedir<Indicadores>(`/api/indicadores?${new URLSearchParams(periodo)}`, indicadoresSchema, signal);
export const fetchExcelIndicador = (
  clave: Indicador,
  { anio, semestre }: Pick<Periodo, "anio" | "semestre">,
) => fetchFichero(`/api/indicadores/${clave}/excel?anio=${anio}&semestre=${semestre}`);
