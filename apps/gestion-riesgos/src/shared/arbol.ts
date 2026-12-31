import { z } from "zod";

export const accionArbolSchema = z.object({
  id: z.string(),
  idAccion: z.number().int(),
  tipoPlan: z.enum(["PM", "PC"]),
  codigo: z.string(),
  descripcion: z.string(),
  responsable: z.string().nullable(),
  fechaInicio: z.string().nullable(),
  fechaFinPrevista: z.string().nullable(),
  fechaFinReal: z.string().nullable(),
  esUltimaAccion: z.boolean(),
  estado: z.string().nullable(),
  vencida: z.boolean(),
  incompleto: z.literal(false),
  anexos: z.number().int(),
});
export type AccionArbol = z.infer<typeof accionArbolSchema>;

export const planArbolSchema = z.object({
  id: z.string(),
  idPlan: z.number().int(),
  tipo: z.enum(["PM", "PC"]),
  codigo: z.string(),
  disparador: z.string(),
  estado: z.string().nullable(),
  fechaActivacion: z.string().nullable(),
  fechaDesactivacion: z.string().nullable(),
  incompleto: z.boolean(),
  motivoIncompleto: z.string().nullable(),
  anexos: z.number().int(),
  acciones: z.array(accionArbolSchema),
});
export type PlanArbol = z.infer<typeof planArbolSchema>;

export const historicoEstadoRiesgoSchema = z.object({
  edicion: z.number().int(),
  fecha: z.string().nullable(),
  estado: z.string(),
  valoracion: z.string().nullable(),
});
export type HistoricoEstadoRiesgo = z.infer<typeof historicoEstadoRiesgoSchema>;

export const riesgoArbolSchema = z.object({
  id: z.string(),
  idRiesgo: z.number().int(),
  codigo: z.string(),
  codigoUnico: z.string(),
  descripcion: z.string(),
  causaRaiz: z.string().nullable(),
  estado: z.string(),
  fechaEstado: z.string().nullable(),
  priorizacion: z.number().int().nullable(),
  impactoGlobal: z.string().nullable(),
  vulnerabilidad: z.string().nullable(),
  valoracion: z.string().nullable(),
  plazo: z.string().nullable(),
  calidad: z.string().nullable(),
  coste: z.string().nullable(),
  mitigacion: z.string().nullable(),
  contingencia: z.string().nullable(),
  requierePlanContingencia: z.boolean(),
  fechaDetectado: z.string().nullable(),
  detectadoPor: z.string().nullable(),
  entidadDetecta: z.string().nullable(),
  origen: z.string().nullable(),
  codigoBiblioteca: z.string().nullable(),
  esAlto: z.boolean(),
  esPrincipal: z.boolean(),
  idRiesgoPrincipal: z.number().int().nullable().optional(),
  retirado: z.boolean(),
  retiradoSinVisar: z.boolean(),
  incompleto: z.boolean(),
  motivoIncompleto: z.string().nullable(),
  anexos: z.number().int(),
  historico: z.array(historicoEstadoRiesgoSchema),
  planes: z.array(planArbolSchema),
});
export type RiesgoArbol = z.infer<typeof riesgoArbolSchema>;

export const edicionResumenSchema = z.object({
  idEdicion: z.number().int(),
  edicion: z.number().int(),
  fechaEdicion: z.string().nullable(),
  fechaPublicacion: z.string().nullable(),
  publicada: z.boolean(),
});
export type EdicionResumen = z.infer<typeof edicionResumenSchema>;

export const edicionDetalleSchema = z.object({
  id: z.string(),
  idEdicion: z.number().int(),
  edicion: z.number().int(),
  publicada: z.boolean(),
  esActiva: z.boolean().optional(),
  esPrimeraEdicion: z.boolean().optional(),
  esUltimaEdicion: z.boolean().optional(),
  propuestaEsUltimaEdicion: z.boolean().optional(),
  fechaPreparadaParaPublicar: z.string().nullable().optional(),
  usuarioProponePublicar: z.string().nullable().optional(),
  propuestaRechazadaFecha: z.string().nullable().optional(),
  propuestaRechazadaMotivo: z.string().nullable().optional(),
  idDocumentoAgedo: z.number().int().nullable().optional(),
  tieneCambiosConEdicionAnterior: z.boolean().optional(),
  fechaEdicion: z.string().nullable(),
  fechaPublicacion: z.string().nullable(),
  fechaMaxProximaPublicacion: z.string().nullable(),
  elaborado: z.string().nullable(),
  revisado: z.string().nullable(),
  aprobado: z.string().nullable(),
  entregadoACliente: z.boolean(),
  comentarios: z.string().nullable(),
  nombreArchivoInforme: z.string().nullable(),
  incompleto: z.boolean(),
  motivosIncompleto: z.array(z.string()),
  anexos: z.number().int(),
  suministradores: z.number().int(),
  fechaUltimoCambio: z.string().nullable(),
  usuarioUltimoCambio: z.string().nullable(),
});
export type EdicionDetalle = z.infer<typeof edicionDetalleSchema>;

export const resumenPublicabilidadSchema = z.object({
  publicable: z.boolean(),
  totalIncompletos: z.number().int(),
  edicionIncompleta: z.boolean(),
  riesgosIncompletos: z.number().int(),
  planesIncompletos: z.number().int(),
});
export type ResumenPublicabilidad = z.infer<typeof resumenPublicabilidadSchema>;

export const proyectoArbolSchema = z.object({
  idProyecto: z.number().int(),
  idExpediente: z.number().int().nullable(),
  proyecto: z.string(),
  nombreProyecto: z.string(),
  nombreParaNodo: z.string().nullable(),
  codigoDocumento: z.string().nullable(),
  juridica: z.string().nullable(),
  cliente: z.string().nullable(),
  responsableCalidad: z.string().nullable(),
  enUte: z.boolean(),
  cerrado: z.boolean(),
  fechaPrevistaCierre: z.string().nullable(),
  fechaCierre: z.string().nullable(),
  fechaFirmaContrato: z.string().nullable(),
});
export type ProyectoArbol = z.infer<typeof proyectoArbolSchema>;

export const arbolRespuestaSchema = z.object({
  proyecto: proyectoArbolSchema,
  ediciones: z.array(edicionResumenSchema),
  edicion: edicionDetalleSchema,
  riesgos: z.array(riesgoArbolSchema),
  publicabilidad: resumenPublicabilidadSchema,
  totalAnexosProyecto: z.number().int(),
  /** Whether the person may write in this project; the edition state is checked apart. */
  puedeModificar: z.boolean().optional(),
  firmantes: z.array(z.string()).optional(),
});
export type ArbolRespuesta = z.infer<typeof arbolRespuestaSchema>;
