import { z } from "zod";

export const datosGeneralesProyectoSchema = z.object({
  idProyecto: z.number().int(),
  idExpediente: z.number().int().nullable(),
  codExp: z.string().nullable(),
  nombreProyecto: z.string(),
  titulo: z.string().nullable(),
  juridica: z.string().nullable(),
  cliente: z.string().nullable(),
  responsableCalidad: z.string().nullable(),
  fechaInicioContrato: z.string().nullable(),
  fechaFinContrato: z.string().nullable(),
  fechaPrevistaCierre: z.string().nullable().optional(),
  fechaFirmaContrato: z.string().nullable().optional(),
  fechaCierre: z.string().nullable(),
  fechaMaxProximaPublicacion: z.string().nullable(),
  paraInformeAvisos: z.boolean(),
  enUte: z.boolean(),
  requiereRiesgoDeBiblioteca: z.boolean().optional(),
  ordinal: z.number().int().nullable().optional(),
  codigoDocumento: z.string().nullable(),
  correoRac: z.string().nullable(),
  elaborado: z.string().nullable(),
  revisado: z.string().nullable(),
  aprobado: z.string().nullable(),
});
export type DatosGeneralesProyecto = z.infer<typeof datosGeneralesProyectoSchema>;

export const responsableProyectoSchema = z.object({
  nombre: z.string(),
  correoSiempre: z.boolean(),
  esJefeProyecto: z.boolean(),
  esPreventa: z.boolean(),
});
export type ResponsableProyecto = z.infer<typeof responsableProyectoSchema>;

export const riesgoOfertaSchema = z.object({
  idRiesgoExt: z.number().int(),
  codRiesgo: z.string().nullable(),
  idEdicion: z.number().int().nullable(),
  edicion: z.number().int().nullable(),
  origen: z.string().nullable(),
  descripcion: z.string().nullable(),
  causaRaiz: z.string().nullable(),
  fechaDetectado: z.string().nullable(),
  motivoNoIntegrado: z.string().nullable(),
  trasladar: z.boolean(),
  codRiesgoBiblioteca: z.string().nullable(),
  idRiesgoTrasladado: z.number().int().nullable(),
  codigoRiesgoTrasladado: z.string().nullable(),
});
export type RiesgoOferta = z.infer<typeof riesgoOfertaSchema>;

export const suministradorProyectoSchema = z.object({
  id: z.number().int(),
  idEdicion: z.number().int().nullable(),
  edicion: z.number().int().nullable(),
  idSuministrador: z.number().int(),
  nombre: z.string(),
  cif: z.string().nullable(),
  idAnexo: z.number().int().nullable(),
  anexoTitulo: z.string().nullable(),
  anexoArchivo: z.string().nullable(),
  evidenciaUte: z.boolean(),
  evidenciaSuministrador: z.boolean(),
});
export type SuministradorProyecto = z.infer<typeof suministradorProyectoSchema>;

export const edicionActivaResumenSchema = z.object({
  idEdicion: z.number().int(),
  edicion: z.number().int(),
  publicada: z.boolean(),
});
export type EdicionActivaResumen = z.infer<typeof edicionActivaResumenSchema>;

export const datosProyectoRespuestaSchema = z.object({
  /** Whether the person may change the main data and the offer risks. */
  puedeModificar: z.boolean().optional(),
  datosGenerales: datosGeneralesProyectoSchema,
  edicionActiva: edicionActivaResumenSchema.nullable().optional(),
  firmantes: z.array(z.string()).optional(),
  responsables: z.array(responsableProyectoSchema),
  riesgosOferta: z.array(riesgoOfertaSchema),
  suministradores: z.array(suministradorProyectoSchema),
});
export type DatosProyectoRespuesta = z.infer<typeof datosProyectoRespuestaSchema>;

export const cambioGlobalItemSchema = z.object({
  idCambio: z.number().int(),
  idProyecto: z.number().int(),
  proyecto: z.string(),
  nombreProyecto: z.string(),
  edicionInicial: z.number().int().nullable(),
  edicionFinal: z.number().int(),
  riesgo: z.string().nullable(),
  nombreCampo: z.string().nullable(),
  descripcion: z.string().nullable(),
  fechaRegistro: z.string().nullable(),
});
export type CambioGlobalItem = z.infer<typeof cambioGlobalItemSchema>;

export const cambiosGlobalRespuestaSchema = z.object({
  elementos: z.array(cambioGlobalItemSchema),
  total: z.number().int(),
});
export type CambiosGlobalRespuesta = z.infer<typeof cambiosGlobalRespuestaSchema>;
