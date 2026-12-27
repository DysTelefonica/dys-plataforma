import { z } from "zod";

/** Los cuatro indicadores que enseña el Access, en su orden, con sus títulos (GenerarInformeExcel.bas:108). */
export const TITULOS_INDICADOR = {
  ABIERTAS: "ABIERTAS EN EL PERIODO",
  REPLAN: "REPLANIFICADAS",
  DURANTE: "ABIERTAS DURANTE EL PERIODO",
  RIESGO: "CON RIESGO ASOCIADO",
} as const;
export type Indicador = keyof typeof TITULOS_INDICADOR;
export const INDICADORES = Object.keys(TITULOS_INDICADOR) as Indicador[];

/** `GET /api/indicadores`: lo que no se indica es lo de hoy en Madrid. */
export const consultaIndicadoresSchema = z.strictObject({
  anio: z.coerce.number().int().min(1900).max(9999).optional(),
  semestre: z.coerce
    .number()
    .pipe(z.union([z.literal(1), z.literal(2)]))
    .optional(),
});
export type ConsultaIndicadores = z.infer<typeof consultaIndicadoresSchema>;

/** `GET /api/indicadores/:clave/excel`: además, el indicador, que va en la ruta. */
export const consultaExcelIndicadorSchema = consultaIndicadoresSchema.extend({
  clave: z.enum(INDICADORES),
});

/** Los dos días entran enteros en el periodo; AAAA-MM-DD. */
export type Periodo = { anio: number; semestre: 1 | 2; desde: string; hasta: string };
export type Indicadores = Periodo & {
  indicadores: { clave: Indicador; titulo: string; total: number }[];
};
