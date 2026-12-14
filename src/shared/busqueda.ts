import { z } from "zod";

/**
 * Búsqueda de expedientes (legacy `FormExpedientesGestion`): los 14 criterios del formulario y el
 * resultado como árbol Acuerdo marco ▸ Lote ▸ Basado sobre `idexpedientepadre`.
 */

/** AM = acuerdo marco, C = expediente individual, L = lote, B = basado (como el legacy). */
export const TIPOS_NODO = ["AM", "C", "L", "B"] as const;
export type TipoNodo = (typeof TIPOS_NODO)[number];

/** Opciones de los grupos de opciones del legacy (`MarcoPecal`, `MarcoPostAgedo`). */
export const OPCIONES_PECAL = ["con", "sin"] as const;
export const OPCIONES_POSTAGEDO = ["no", "solo"] as const;

/**
 * Criterios en la query string. Ausente = «Todos». Los valores por defecto del legacy
 * (Ámbito = DEFENSA, Post-AGEDO = No) los pone el cliente, no el servidor.
 */
export const criteriosBusquedaSchema = z.strictObject({
  /** Palabra clave: título, nemotécnico, Nº Exp o ID; cada palabra debe aparecer. */
  q: z.string().trim().max(200).optional(),
  estado: z.string().min(1).max(100).optional(),
  contratista: z.string().min(1).max(255).optional(),
  pecal: z.enum(OPCIONES_PECAL).optional(),
  /** Grado de clasificación (`tbgradosclasificacion.gradoclasificacion`). */
  seguridad: z.string().min(1).max(255).optional(),
  ambito: z.string().min(1).max(50).optional(),
  /** Nº Exp: el código largo que muestra la web (EXP-…). */
  codigo: z.string().min(1).max(255).optional(),
  idexp: z.coerce.number().int().positive().optional(),
  tecnico: z.string().min(1).max(255).optional(),
  calidad: z.string().min(1).max(255).optional(),
  comercial: z.string().min(1).max(255).optional(),
  jp: z.string().min(1).max(255).optional(),
  rac: z.string().min(1).max(255).optional(),
  postagedo: z.enum(OPCIONES_POSTAGEDO).optional(),
});
export type CriteriosBusqueda = z.infer<typeof criteriosBusquedaSchema>;

export const nodoBusquedaSchema = z.object({
  id: z.number().int(),
  /** Id del nodo padre si también viene en `nodos`; null en las raíces (AM o C). */
  padre: z.number().int().nullable(),
  tipo: z.enum(TIPOS_NODO),
  codigo: z.string(),
  titulo: z.string(),
  nemotecnico: z.string().nullable(),
  estado: z.string().nullable(),
  organo: z.string().nullable(),
  ejercito: z.string().nullable(),
  inicio: z.string().nullable(),
  fin: z.string().nullable(),
  contratista: z.string().nullable(),
  /** false = no cumple los criterios; viene como «contexto» porque contiene resultados. */
  coincide: z.boolean(),
});
export type NodoBusqueda = z.infer<typeof nodoBusquedaSchema>;

export const resultadoBusquedaSchema = z.object({
  /** Coincidencias más sus ancestros de contexto, ordenados por código. */
  nodos: z.array(nodoBusquedaSchema),
  /** Solo coincidencias, por tipo. */
  recuentos: z.object({
    am: z.number().int(),
    individuales: z.number().int(),
    lotes: z.number().int(),
    basados: z.number().int(),
  }),
});
export type ResultadoBusqueda = z.infer<typeof resultadoBusquedaSchema>;

/** Valores para los desplegables y grupos de opciones, sacados de los datos. */
export const opcionesBusquedaSchema = z.object({
  estados: z.array(z.string()),
  contratistas: z.array(z.string()),
  seguridad: z.array(z.string()),
  ambitos: z.array(z.string()),
  codigos: z.array(z.string()),
  ids: z.array(z.number().int()),
  tecnicos: z.array(z.string()),
  calidad: z.array(z.string()),
  comerciales: z.array(z.string()),
  jps: z.array(z.string()),
  racs: z.array(z.string()),
});
export type OpcionesBusqueda = z.infer<typeof opcionesBusquedaSchema>;
