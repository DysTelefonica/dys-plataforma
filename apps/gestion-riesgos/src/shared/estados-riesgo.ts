import { z } from "zod";

export const ACCIONES_VISADO = [
  "aprobar",
  "rechazar",
  "quitar-aprobacion",
  "quitar-rechazo",
] as const;
export type AccionVisado = (typeof ACCIONES_VISADO)[number];
export const accionVisadoSchema = z.enum(ACCIONES_VISADO);

const fechaOpcionalSchema = z.preprocess(
  (val) => {
    if (val === undefined || val === null) return undefined;
    if (typeof val === "string") {
      const trimmed = val.trim();
      return trimmed === "" ? undefined : trimmed;
    }
    return val;
  },
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener formato AAAA-MM-DD.")
    .optional(),
);

export const proponerAceptacionBodySchema = z.object({
  justificacion: z
    .string()
    .trim()
    .min(1, "La justificación de aceptación del riesgo es obligatoria.")
    .max(4000, "La justificación de aceptación no puede superar los 4000 caracteres."),
  fecha: fechaOpcionalSchema,
});
export type ProponerAceptacionBody = z.infer<typeof proponerAceptacionBodySchema>;

export const cancelarAceptacionBodySchema = z.object({
  nuevaMitigacion: z
    .string()
    .trim()
    .min(1, "Debe seleccionar una nueva estrategia de mitigación distinta de «Aceptar».")
    .max(15),
});
export type CancelarAceptacionBody = z.infer<typeof cancelarAceptacionBodySchema>;

export const visarEstadoBodySchema = z.object({
  accion: accionVisadoSchema,
  fecha: fechaOpcionalSchema,
});
export type VisarEstadoBody = z.infer<typeof visarEstadoBodySchema>;

export const proponerRetiradaBodySchema = z.object({
  fechaRetirado: z
    .string()
    .trim()
    .regex(
      /^\d{4}-\d{2}-\d{2}$/,
      "La fecha de retirada es obligatoria y debe tener formato AAAA-MM-DD.",
    ),
  justificacion: z
    .string()
    .trim()
    .min(1, "La justificación de retirada del riesgo es obligatoria.")
    .max(4000, "La justificación de retirada no puede superar los 4000 caracteres."),
});
export type ProponerRetiradaBody = z.infer<typeof proponerRetiradaBodySchema>;

export const estadoRiesgoMutadoResponseSchema = z.object({
  idRiesgo: z.number().int().positive(),
  idEdicion: z.number().int().positive(),
  estado: z.string(),
  fechaEstado: z.string().nullable(),
  mitigacion: z.string().nullable(),
  requierePlanContingencia: z.boolean(),
  accionesCerradas: z.number().int().nonnegative().optional(),
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type EstadoRiesgoMutadoResponse = z.infer<typeof estadoRiesgoMutadoResponseSchema>;
