import { z } from "zod";

const fechaIsoOpcionalSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener formato AAAA-MM-DD.")
  .nullable()
  .optional();

export const actualizarEdicionBodySchema = z.object({
  elaborado: z
    .string()
    .trim()
    .min(1, "La persona que elabora es obligatoria.")
    .max(255, "La persona que elabora supera el máximo permitido."),
  revisado: z
    .string()
    .trim()
    .min(1, "La persona que revisa es obligatoria.")
    .max(255, "La persona que revisa supera el máximo permitido."),
  aprobado: z
    .string()
    .trim()
    .min(1, "La persona que aprueba es obligatoria.")
    .max(255, "La persona que aprueba supera el máximo permitido."),
  entregadoACliente: z.boolean().optional(),
  comentarios: z
    .string()
    .trim()
    .max(4000, "Los comentarios superan el máximo permitido.")
    .nullable()
    .optional(),
  fechaMaxProximaPublicacion: fechaIsoOpcionalSchema,
  /** Optional in PATCH metadata; strictly restricted to authorized Technician per E04-7. */
  propuestaEsUltimaEdicion: z.boolean().optional(),
});
export type ActualizarEdicionBody = z.infer<typeof actualizarEdicionBodySchema>;

export const marcarUltimaPublicacionBodySchema = z.object({
  propuestaEsUltimaEdicion: z.boolean(),
});
export type MarcarUltimaPublicacionBody = z.infer<typeof marcarUltimaPublicacionBodySchema>;

export const edicionActualizadaResponseSchema = z.object({
  idProyecto: z.number().int(),
  idEdicion: z.number().int(),
  edicion: z.number().int(),
  elaborado: z.string().nullable(),
  revisado: z.string().nullable(),
  aprobado: z.string().nullable(),
  entregadoACliente: z.boolean(),
  comentarios: z.string().nullable(),
  fechaMaxProximaPublicacion: z.string().nullable(),
  propuestaEsUltimaEdicion: z.boolean(),
});
export type EdicionActualizadaResponse = z.infer<typeof edicionActualizadaResponseSchema>;

export const ultimaPublicacionResponseSchema = z.object({
  idProyecto: z.number().int(),
  idEdicion: z.number().int(),
  edicion: z.number().int(),
  propuestaEsUltimaEdicion: z.boolean(),
});
export type UltimaPublicacionResponse = z.infer<typeof ultimaPublicacionResponseSchema>;

export const edicionReabiertaResponseSchema = z.object({
  reabierta: z.literal(true),
  idProyecto: z.number().int(),
  idEdicion: z.number().int(),
  edicion: z.number().int(),
  accionesPmRestauradas: z.number().int(),
  accionesPcRestauradas: z.number().int(),
  reversasPmEliminadas: z.number().int(),
  reversasPcEliminadas: z.number().int(),
  fechaCierreLimpiada: z.boolean(),
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type EdicionReabiertaResponse = z.infer<typeof edicionReabiertaResponseSchema>;

export const edicionEliminadaResponseSchema = z.object({
  eliminada: z.literal(true),
  idProyecto: z.number().int(),
  idEdicionEliminada: z.number().int(),
  edicionEliminada: z.number().int(),
  idEdicionActivaSiguiente: z.number().int(),
  edicionActivaSiguiente: z.number().int(),
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type EdicionEliminadaResponse = z.infer<typeof edicionEliminadaResponseSchema>;
