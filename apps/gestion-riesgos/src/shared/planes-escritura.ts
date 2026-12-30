import { z } from "zod";

/** Shared schemas and contracts for Phase 3 Slice 3B: plans, plan actions, and risk prioritization. */

export const TIPOS_PLAN_RUTA = ["mitigacion", "contingencia"] as const;
export const tipoPlanRutaSchema = z.enum(TIPOS_PLAN_RUTA);
export type TipoPlanRuta = z.infer<typeof tipoPlanRutaSchema>;

export const ESTADOS_PLAN = [
  "SinAcciones",
  "Definido",
  "Planificado",
  "Activo",
  "Finalizado",
] as const;
export type EstadoPlan = (typeof ESTADOS_PLAN)[number];

const fechaOpcionalSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    const limpio = typeof v === "string" ? v.trim() : "";
    return limpio ? limpio : null;
  })
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), {
    message: "La fecha debe tener formato AAAA-MM-DD.",
  });

export const crearPlanBodySchema = z.object({
  tipo: tipoPlanRutaSchema,
  disparador: z.string().trim().min(1, "La denominación o disparador del plan es obligatoria."),
  fechaActivacion: fechaOpcionalSchema.optional().default(null),
});
export type CrearPlanBody = z.infer<typeof crearPlanBodySchema>;

export const actualizarPlanBodySchema = z.object({
  disparador: z.string().trim().min(1, "La denominación o disparador del plan es obligatoria."),
  fechaActivacion: fechaOpcionalSchema.optional(),
});
export type ActualizarPlanBody = z.infer<typeof actualizarPlanBodySchema>;

export const planMutadoResponseSchema = z.object({
  idPlan: z.number().int(),
  idRiesgo: z.number().int(),
  idEdicion: z.number().int(),
  tipo: tipoPlanRutaSchema,
  codigo: z.string(),
  disparador: z.string(),
  estado: z.string(),
  fechaActivacion: z.string().nullable(),
  fechaDesactivacion: z.string().nullable(),
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type PlanMutadoResponse = z.infer<typeof planMutadoResponseSchema>;

export const planEliminadoResponseSchema = z.object({
  eliminado: z.literal(true),
  idPlan: z.number().int(),
  idRiesgo: z.number().int(),
  idEdicion: z.number().int(),
  tipo: tipoPlanRutaSchema,
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type PlanEliminadoResponse = z.infer<typeof planEliminadoResponseSchema>;

export const accionPlanBodySchema = z.object({
  accion: z.string().trim().min(1, "La descripción de la acción es obligatoria."),
  responsable: z.string().trim().min(1, "Debe seleccionar la persona responsable de la acción."),
  fechaInicio: fechaOpcionalSchema.optional().default(null),
  fechaFinPrevista: fechaOpcionalSchema.optional().default(null),
  fechaFinReal: fechaOpcionalSchema.optional().default(null),
});
export type AccionPlanBody = z.infer<typeof accionPlanBodySchema>;

export const accionMutadaResponseSchema = z.object({
  idAccion: z.number().int(),
  idPlan: z.number().int(),
  idRiesgo: z.number().int(),
  idEdicion: z.number().int(),
  tipo: tipoPlanRutaSchema,
  codigo: z.string(),
  estadoAccion: z.string(),
  estadoPlan: z.string(),
  necesitaReplanificacion: z.boolean(),
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type AccionMutadaResponse = z.infer<typeof accionMutadaResponseSchema>;

export const accionEliminadaResponseSchema = z.object({
  eliminado: z.literal(true),
  idAccion: z.number().int(),
  idPlan: z.number().int(),
  idRiesgo: z.number().int(),
  idEdicion: z.number().int(),
  tipo: tipoPlanRutaSchema,
  estadoPlan: z.string(),
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type AccionEliminadaResponse = z.infer<typeof accionEliminadaResponseSchema>;

export const riesgoPriorizacionItemSchema = z.object({
  idRiesgo: z.number().int(),
  codigo: z.string(),
  descripcion: z.string(),
  causaRaiz: z.string().nullable(),
  valoracion: z.string().nullable(),
  estado: z.string(),
  priorizacion: z.number().int().nullable(),
  priorizacionEdicionAnterior: z.number().int().nullable(),
});
export type RiesgoPriorizacionItem = z.infer<typeof riesgoPriorizacionItemSchema>;

export const priorizacionRespuestaSchema = z.object({
  proyecto: z.object({
    idProyecto: z.number().int(),
    proyecto: z.string(),
    nombreProyecto: z.string(),
    cerrado: z.boolean(),
  }),
  edicion: z.object({
    idEdicion: z.number().int(),
    edicion: z.number().int(),
    publicada: z.boolean(),
    esEdicionActiva: z.boolean(),
    propuestaEsUltimaEdicion: z.boolean(),
    fechaEdicion: z.string().nullable(),
    fechaPublicacion: z.string().nullable(),
  }),
  puedeEditar: z.boolean(),
  totalActivos: z.number().int(),
  riesgos: z.array(riesgoPriorizacionItemSchema),
});
export type PriorizacionRespuesta = z.infer<typeof priorizacionRespuestaSchema>;

export const guardarPriorizacionBodySchema = z.object({
  priorizaciones: z.array(
    z.object({
      idRiesgo: z.number().int().positive(),
      priorizacion: z.number().int().nullable(),
    }),
  ),
});
export type GuardarPriorizacionBody = z.infer<typeof guardarPriorizacionBodySchema>;

export const guardarPriorizacionResponseSchema = z.object({
  idEdicion: z.number().int(),
  actualizados: z.number().int(),
  totalActivos: z.number().int(),
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type GuardarPriorizacionResponse = z.infer<typeof guardarPriorizacionResponseSchema>;

/** Converts tree plan type ("PM" | "PC") to API route slug ("mitigacion" | "contingencia"). */
export function tipoPlanARuta(tipo: "PM" | "PC"): TipoPlanRuta {
  return tipo === "PM" ? "mitigacion" : "contingencia";
}

/** Human-readable Spanish label for the plan trigger/title field. */
export function etiquetaDisparadorPlan(tipo: TipoPlanRuta | "PM" | "PC"): string {
  return tipo === "mitigacion" || tipo === "PM" ? "Denominación" : "Disparador";
}
