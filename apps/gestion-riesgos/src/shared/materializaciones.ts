import { z } from "zod";

const fechaRequeridaSchema = z
  .string()
  .trim()
  .min(1, "La fecha de materialización es obligatoria.");

export const materializarRiesgoBodySchema = z.object({
  fecha: fechaRequeridaSchema,
  idPlanContingencia: z.number().int().positive().nullable().optional(),
});
export type MaterializarRiesgoBody = z.infer<typeof materializarRiesgoBodySchema>;

export const editarMaterializacionBodySchema = z.object({
  fecha: fechaRequeridaSchema,
  idPlanContingencia: z.number().int().positive().nullable().optional(),
});
export type EditarMaterializacionBody = z.infer<typeof editarMaterializacionBodySchema>;

export const materializacionMutadaResponseSchema = z.object({
  idMaterializacion: z.number().int().positive(),
  idRiesgo: z.number().int().positive(),
  idEdicion: z.number().int().positive(),
  codigoRiesgo: z.string(),
  estado: z.string(),
  fechaEstado: z.string(),
  fechaMaterializado: z.string().nullable(),
  esMaterializacion: z.boolean(),
  idPlanContingencia: z.number().int().nullable(),
  requierePlanContingencia: z.boolean(),
  fechaMaxProximaPublicacion: z.string().nullable(),
});
export type MaterializacionMutadaResponse = z.infer<typeof materializacionMutadaResponseSchema>;

export const estadoDecisionNcSchema = z.enum(["pendiente", "no-nc", "vinculada"]);
export type EstadoDecisionNc = z.infer<typeof estadoDecisionNcSchema>;

export const ncExistenteOpcionSchema = z.object({
  idNoConformidad: z.number().int().positive(),
  codigo: z.string(),
  expediente: z.string(),
  proyecto: z.string().nullable(),
  descripcion: z.string().nullable(),
  fechaApertura: z.string().nullable(),
  estado: z.string().nullable(),
  cerrada: z.boolean(),
  delMismoProyecto: z.boolean(),
});
export type NcExistenteOpcion = z.infer<typeof ncExistenteOpcionSchema>;

export const materializacionDecisionItemSchema = z.object({
  id: z.number().int().positive(),
  idEdicion: z.number().int(),
  edicion: z.number().int().nullable(),
  codigoRiesgo: z.string(),
  fecha: z.string().nullable(),
  esMaterializacion: z.boolean(),
  idPlanContingencia: z.number().int().nullable(),
  codigoPlanContingencia: z.string().nullable(),
  estado: z.string().nullable(),
  idNc: z.number().int().nullable(),
  codigoNc: z.string().nullable(),
  paraNc: z.enum(["Sí", "No"]).nullable(),
  fechaDecision: z.string().nullable(),
  estadoDecision: estadoDecisionNcSchema,
});
export type MaterializacionDecisionItem = z.infer<typeof materializacionDecisionItemSchema>;

export const decisionNcContextoResponseSchema = z.object({
  proyecto: z.object({
    idProyecto: z.number().int(),
    proyecto: z.string(),
    nombreProyecto: z.string(),
  }),
  riesgo: z.object({
    idRiesgo: z.number().int(),
    codigo: z.string(),
    descripcion: z.string(),
    estado: z.string(),
  }),
  idInicial: z.number().int().positive().nullable(),
  materializaciones: z.array(materializacionDecisionItemSchema),
  ncsDisponibles: z.array(ncExistenteOpcionSchema),
});
export type DecisionNcContextoResponse = z.infer<typeof decisionNcContextoResponseSchema>;

export const guardarDecisionNcBodySchema = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("no-nc"),
  }),
  z.object({
    accion: z.literal("vincular-nc"),
    idNc: z
      .number({ message: "Debe seleccionar una no conformidad existente." })
      .int("El identificador de la no conformidad no es válido.")
      .positive("El identificador de la no conformidad no es válido."),
  }),
  z.object({
    accion: z.literal("revocar"),
  }),
]);
export type GuardarDecisionNcBody = z.infer<typeof guardarDecisionNcBodySchema>;

export const decisionNcMutadaResponseSchema = z.object({
  idMaterializacion: z.number().int().positive(),
  idRiesgo: z.number().int().positive(),
  idNc: z.number().int().nullable(),
  codigoNc: z.string().nullable(),
  paraNc: z.enum(["Sí", "No"]).nullable(),
  fechaDecision: z.string().nullable(),
  estadoDecision: estadoDecisionNcSchema,
});
export type DecisionNcMutadaResponse = z.infer<typeof decisionNcMutadaResponseSchema>;
