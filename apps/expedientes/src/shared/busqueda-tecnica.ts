import { z } from "zod";
import { OPCIONES_CONSULTA, TIPOS_NODO } from "./busqueda.js";

/** Máximo de empresas separadas por «|» admitidas en `criteriosTecnicosSchema.empresa`. */
export const MAX_EMPRESAS_BUSQUEDA_TECNICA = 20;

/**
 * Búsqueda Simplificada (legacy `FormExpedientesGestionTecnica`, «Abrir como técnico»): cinco criterios
 * en AND y una lista plana de todos los expedientes. Solo lectura. Ausente = «Todos».
 */
export const criteriosTecnicosSchema = z.strictObject({
  /** Palabra clave: la misma regla que la búsqueda completa (`condicionesPalabraClave`). */
  q: z.string().trim().max(200).optional(),
  /** Título del estado calculado (`ESTADOS_TITULO`), el valor del combo del legacy. */
  estado: z.string().min(1).max(100).optional(),
  /** Nº Exp: `CodExp` igual (sin distinguir mayúsculas ni tildes). */
  codexp: z.string().min(1).max(255).optional(),
  /** Miembro del proyecto: jefe de proyecto con ese nombre. */
  miembro: z.string().min(1).max(255).optional(),
  /** Empresa: la cadena de contratistas principales unidos con «|» (cada elemento debe serlo). */
  empresa: z
    .string()
    .min(1)
    .max(1000)
    .refine((v) => v.split("|").length <= MAX_EMPRESAS_BUSQUEDA_TECNICA, {
      message: `Como máximo ${MAX_EMPRESAS_BUSQUEDA_TECNICA} empresas.`,
    })
    .optional(),
});
export type CriteriosTecnicos = z.infer<typeof criteriosTecnicosSchema>;

/** «Exportar»: los mismos criterios y la elección Completa/Simple del diálogo (sin ella, la completa). */
export const exportarTecnicaSchema = criteriosTecnicosSchema.extend({
  consulta: z.enum(OPCIONES_CONSULTA).optional(),
});

export const filaTecnicaSchema = z.object({
  id: z.number().int(),
  /** AM, L, B o C en todas las filas (el legacy deja vacío el de lotes y basados). */
  tipo: z.enum(TIPOS_NODO),
  /** `CodExp` (el «NºExp» de la lista del legacy). */
  codExp: z.string().nullable(),
  titulo: z.string(),
  inicio: z.string().nullable(),
  fin: z.string().nullable(),
  finGarantia: z.string().nullable(),
  /** Título del estado calculado; `null` si el cálculo falla (el legacy deja la celda vacía). */
  estado: z.string().nullable(),
});
export type FilaTecnica = z.infer<typeof filaTecnicaSchema>;

/** Todas las filas que cumplen los criterios, por `idexpediente` y sin tope. */
export const resultadoTecnicoSchema = z.object({ filas: z.array(filaTecnicaSchema) });
export type ResultadoTecnico = z.infer<typeof resultadoTecnicoSchema>;

/** Valores de los desplegables (sin «Todos»), de las tablas vivas como `modBusquedaVivo`. */
export const opcionesTecnicasSchema = z.object({
  estados: z.array(z.string()),
  codigos: z.array(z.string()),
  miembros: z.array(z.string()),
  empresas: z.array(z.string()),
});
export type OpcionesTecnicas = z.infer<typeof opcionesTecnicasSchema>;
