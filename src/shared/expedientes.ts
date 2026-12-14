import { z } from "zod";
import { tareaIdSchema } from "./tareas.js";

export const PAGINA_MAX = 200;
export const PAGINA_DEFECTO = 50;

/** Las únicas columnas por las que se puede ordenar la bandeja; cualquier otra es un 400. */
export const COLUMNAS_ORDEN = [
  "codigo",
  "titulo",
  "organo",
  "estado",
  "tipo",
  "adjudicado",
  "importe",
  "fin",
  "adjudicacion",
  "oferta",
] as const;
export type ColumnaOrden = (typeof COLUMNAS_ORDEN)[number];

export const TIPOS = ["expediente", "basado", "acuerdo_marco"] as const;
export type Tipo = (typeof TIPOS)[number];

/** Los estados se guardan como identificadores (`EnEjecucion`); este es el texto que se muestra. */
export const ESTADO_TEXTO: Record<string, string> = {
  Preoferta: "Preoferta",
  Oferta: "Oferta",
  Adjudicada: "Adjudicada",
  EnEjecucion: "En ejecución",
  EnGarantia: "En garantía",
  Cerrado: "Cerrado",
  Desestimado: "Desestimado",
  Perdido: "Perdido",
  Desconocido: "Desconocido",
};

const fecha = z.iso.date();

/** Filtros, búsqueda y orden: `?sort=&dir=&q=&estado=&organo=&tipo=&adjudicado=&tarea=&…Desde=&…Hasta=`. */
const camposFiltro = {
  sort: z.enum(COLUMNAS_ORDEN).default("codigo"),
  dir: z.enum(["asc", "desc"]).default("asc"),
  q: z.string().trim().max(200).optional(),
  estado: z.string().min(1).max(100).optional(),
  organo: z.coerce.number().int().positive().optional(),
  tipo: z.enum(TIPOS).optional(),
  adjudicado: z.enum(["Sí", "No"]).optional(),
  tarea: tareaIdSchema.optional(),
  adjudicacionDesde: fecha.optional(),
  adjudicacionHasta: fecha.optional(),
  finDesde: fecha.optional(),
  finHasta: fecha.optional(),
  ofertaDesde: fecha.optional(),
  ofertaHasta: fecha.optional(),
};

/** La bandeja añade la paginación; la exportación a Excel no. */
const camposConsulta = {
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(PAGINA_MAX).default(PAGINA_DEFECTO),
  ...camposFiltro,
};

export const RANGOS_FECHA = [
  { clave: "adjudicacion", etiqueta: "Adjudicación" },
  { clave: "fin", etiqueta: "Fin de contrato" },
  { clave: "oferta", etiqueta: "Oferta" },
] as const;

const validarRangos = (
  c: Partial<Record<`${(typeof RANGOS_FECHA)[number]["clave"]}${"Desde" | "Hasta"}`, string>>,
  ctx: z.RefinementCtx,
) => {
  for (const { clave } of RANGOS_FECHA) {
    const desde = c[`${clave}Desde`];
    const hasta = c[`${clave}Hasta`];
    if (desde && hasta && desde > hasta) {
      ctx.addIssue({
        code: "custom",
        path: [`${clave}Hasta`],
        message: "Hasta es anterior a desde",
      });
    }
  }
};

export const consultaExpedientesSchema = z.strictObject(camposConsulta).superRefine(validarRangos);
export const filtrosExpedientesSchema = z.strictObject(camposFiltro).superRefine(validarRangos);
export type FiltrosExpedientes = z.infer<typeof filtrosExpedientesSchema>;
export type ConsultaExpedientes = z.infer<typeof consultaExpedientesSchema>;

export const expedienteFilaSchema = z.object({
  id: z.number().int(),
  codigo: z.string(),
  titulo: z.string(),
  organo: z.string().nullable(),
  estado: z.string().nullable(),
  tipo: z.enum(TIPOS).nullable(),
  adjudicado: z.string().nullable(),
  importe: z.number().nullable(),
  fin: z.string().nullable(),
  adjudicacion: z.string().nullable(),
  oferta: z.string().nullable(),
});
export type ExpedienteFila = z.infer<typeof expedienteFilaSchema>;

export const paginaExpedientesSchema = z.object({
  total: z.number().int(),
  page: z.number().int(),
  size: z.number().int(),
  paginas: z.number().int(),
  items: z.array(expedienteFilaSchema),
});
export type PaginaExpedientes = z.infer<typeof paginaExpedientesSchema>;

export const filtrosDisponiblesSchema = z.object({
  estados: z.array(z.string()),
  organos: z.array(z.object({ id: z.number().int(), nombre: z.string() })),
});
export type FiltrosDisponibles = z.infer<typeof filtrosDisponiblesSchema>;
