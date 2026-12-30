import { z } from "zod";
import { historicoEstadoRiesgoSchema, planArbolSchema } from "./arbol.js";
import { anexoItemSchema } from "./biblioteca.js";

export const materializacionRiesgoSchema = z.object({
  id: z.number().int(),
  idEdicion: z.number().int(),
  edicion: z.number().int().nullable(),
  codigoRiesgo: z.string(),
  fecha: z.string().nullable(),
  esMaterializacion: z.boolean(),
  idNc: z.number().int().nullable(),
  paraNc: z.boolean(),
  paraNcTexto: z.string().nullable().optional(),
  fechaDecision: z.string().nullable(),
  estado: z.string().nullable(),
  idPlanContingencia: z.number().int().nullable(),
});
export type MaterializacionRiesgo = z.infer<typeof materializacionRiesgoSchema>;

export const ncVinculadaSchema = z.object({
  id: z.number().int(),
  idRiesgo: z.number().int().nullable(),
  idNc: z.number().int().nullable(),
  fechaRegistro: z.string().nullable(),
  paraNc: z.boolean(),
  fechaDecision: z.string().nullable(),
});
export type NcVinculada = z.infer<typeof ncVinculadaSchema>;

export const fichaRiesgoProyectoSchema = z.object({
  idProyecto: z.number().int(),
  proyecto: z.string(),
  nombreProyecto: z.string(),
  codigoDocumento: z.string().nullable(),
  cerrado: z.boolean(),
});

export const fichaRiesgoEdicionSchema = z.object({
  idEdicion: z.number().int(),
  edicion: z.number().int(),
  publicada: z.boolean(),
  fechaEdicion: z.string().nullable(),
  fechaPublicacion: z.string().nullable(),
});

export const fichaRiesgoDetalleSchema = z.object({
  idRiesgo: z.number().int(),
  idEdicion: z.number().int(),
  codigo: z.string(),
  codigoUnico: z.string(),
  priorizacion: z.number().int().nullable(),
  origen: z.string().nullable(),
  codigoBiblioteca: z.string().nullable(),
  requiereRiesgoBiblioteca: z.boolean(),
  descripcion: z.string(),
  causaRaiz: z.string().nullable(),
  plazo: z.string().nullable(),
  calidad: z.string().nullable(),
  coste: z.string().nullable(),
  impactoGlobal: z.string().nullable(),
  vulnerabilidad: z.string().nullable(),
  valoracion: z.string().nullable(),
  mitigacion: z.string().nullable(),
  contingencia: z.string().nullable(),
  requierePlanContingencia: z.boolean(),
  estado: z.string(),
  fechaEstado: z.string().nullable(),
  fechaDetectado: z.string().nullable(),
  detectadoPor: z.string().nullable(),
  entidadDetecta: z.string().nullable(),
  fechaMaterializado: z.string().nullable(),
  fechaRetirado: z.string().nullable(),
  fechaCerrado: z.string().nullable(),
  fechaMitigacionAceptar: z.string().nullable(),
  justificacionAceptacion: z.string().nullable(),
  fechaJustificacionAceptacion: z.string().nullable(),
  fechaAprobacionAceptacion: z.string().nullable(),
  fechaRechazoAceptacion: z.string().nullable(),
  justificacionRetiro: z.string().nullable(),
  fechaJustificacionRetiro: z.string().nullable(),
  fechaAprobacionRetiro: z.string().nullable(),
  fechaRechazoRetiro: z.string().nullable(),
  esPrincipal: z.boolean(),
  idRiesgoPrincipal: z.number().int().nullable().optional(),
  riesgoPendienteRetipificacion: z.boolean().optional(),
  fechaRiesgoParaRetipificar: z.string().nullable().optional(),
  fechaRiesgoRetipificado: z.string().nullable().optional(),
  esAlto: z.boolean(),
  retirado: z.boolean(),
  retiradoSinVisar: z.boolean(),
  incompleto: z.boolean(),
  motivoIncompleto: z.string().nullable(),
});

export const fichaRiesgoRespuestaSchema = z.object({
  proyecto: fichaRiesgoProyectoSchema,
  edicion: fichaRiesgoEdicionSchema,
  riesgo: fichaRiesgoDetalleSchema,
  planes: z.array(planArbolSchema),
  materializaciones: z.array(materializacionRiesgoSchema),
  ncsVinculadas: z.array(ncVinculadaSchema),
  anexos: z.array(anexoItemSchema),
  historico: z.array(historicoEstadoRiesgoSchema),
});
export type FichaRiesgoRespuesta = z.infer<typeof fichaRiesgoRespuestaSchema>;
