import { z } from "zod";

export function esFechaIsoCalendarioValida(valor: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (!m) return false;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const d = new Date(anio, mes - 1, dia);
  return d.getFullYear() === anio && d.getMonth() + 1 === mes && d.getDate() === dia;
}

export const siNoSchema = z.enum(["Sí", "No"]);
export type SiNo = z.infer<typeof siNoSchema>;

export const EXPEDIENTES_POR_PAGINA = 50;

export const buscarExpedientesQuerySchema = z.object({
  q: z.string().trim().max(200).optional().default(""),
  idResponsableCalidad: z.coerce.number().int().positive().max(32767).optional(),
  pagina: z.coerce.number().int().positive().max(100_000).optional().default(1),
});
export type BuscarExpedientesQuery = z.infer<typeof buscarExpedientesQuerySchema>;

export const expedienteCandidatoSchema = z.object({
  idExpediente: z.number().int().positive(),
  codExp: z.string(),
  codExpLargo: z.string().nullable(),
  nemotecnico: z.string().nullable(),
  titulo: z.string().nullable(),
  codigoActividad: z.string().nullable(),
  juridicas: z.string(),
  cliente: z.string().nullable(),
  correoRac: z.string().nullable(),
  enUteSugerido: z.boolean(),
  codigoDocumentoSugerido: z.string(),
  nombreProyectoSugerido: z.string(),
  responsableCalidad: z.string().nullable(),
  responsablesCount: z.number().int().nonnegative(),
  responsablesAutorizados: z.array(z.string()),
  fechaInicioContrato: z.string().nullable(),
  fechaFinContrato: z.string().nullable(),
  fechaFirmaContrato: z.string().nullable(),
  yaTieneGestion: z.boolean(),
  idProyectoExistente: z.number().int().nullable(),
});
export type ExpedienteCandidato = z.infer<typeof expedienteCandidatoSchema>;

export const buscarExpedientesResponseSchema = z.object({
  total: z.number().int().nonnegative(),
  expedientes: z.array(expedienteCandidatoSchema),
  tecnicos: z.array(z.string()),
  responsablesCalidad: z.array(z.object({ id: z.number().int(), nombre: z.string() })),
});
export type BuscarExpedientesResponse = z.infer<typeof buscarExpedientesResponseSchema>;

export const datosExpedienteSchema = expedienteCandidatoSchema;
export type DatosExpediente = z.infer<typeof datosExpedienteSchema>;

const camposGestionBaseSchema = z.object({
  proyecto: z.string().trim().min(1, "El código de expediente es obligatorio.").max(255),
  nombreProyecto: z.string().trim().min(1, "El nombre del proyecto es obligatorio.").max(255),
  juridica: z.string().trim().min(1, "La jurídica es obligatoria.").max(255),
  cliente: z.string().trim().max(255).nullable().optional(),
  codigoDocumento: z.string().trim().min(1, "El código de documento es obligatorio.").max(255),
  nombreUsuarioCalidad: z
    .string()
    .trim()
    .min(1, "El responsable de Calidad es obligatorio.")
    .max(255),
  elaborado: z.string().trim().min(1, "La persona que elabora es obligatoria.").max(255),
  revisado: z.string().trim().min(1, "La persona que revisa es obligatoria.").max(255),
  aprobado: z.string().trim().min(1, "La persona que aprueba es obligatoria.").max(255),
  paraInformeAvisos: siNoSchema.default("Sí"),
  enUte: siNoSchema.default("No"),
  correoRac: z.string().trim().max(255).nullable().optional(),
  fechaPrevistaCierre: z
    .string()
    .trim()
    .refine(
      esFechaIsoCalendarioValida,
      "La fecha prevista de cierre debe ser una fecha válida con formato AAAA-MM-DD.",
    )
    .nullable()
    .optional()
    .or(z.literal("").transform(() => null)),
});

/** On creation the client, the RAC email and the signature date come from the expediente. */
export const crearGestionBodySchema = camposGestionBaseSchema
  .omit({ cliente: true, correoRac: true })
  .extend({
    idExpediente: z.number().int().positive("Debe seleccionar un expediente válido."),
  });
export type CrearGestionBody = z.infer<typeof crearGestionBodySchema>;

export const actualizarGestionBodySchema = camposGestionBaseSchema;
export type ActualizarGestionBody = z.infer<typeof actualizarGestionBodySchema>;

export const gestionMutadaResponseSchema = z.object({
  idProyecto: z.number().int().positive(),
  idEdicion: z.number().int().positive().nullable(),
  nombreProyecto: z.string(),
  fechaMaxProximaPublicacion: z.string().nullable().optional(),
});
export type GestionMutadaResponse = z.infer<typeof gestionMutadaResponseSchema>;

export const gestionEliminadaResponseSchema = z.object({
  eliminado: z.literal(true),
  idProyecto: z.number().int().positive(),
});
export type GestionEliminadaResponse = z.infer<typeof gestionEliminadaResponseSchema>;

export const crearRiesgoOfertaBodySchema = z.object({
  descripcion: z
    .string()
    .trim()
    .min(1, "La descripción del riesgo de oferta es obligatoria.")
    .max(4000),
  causaRaiz: z.string().trim().max(255).nullable().optional(),
  fechaDetectado: z
    .string()
    .trim()
    .refine(
      esFechaIsoCalendarioValida,
      "La fecha de detección debe ser una fecha válida con formato AAAA-MM-DD.",
    ),
  trasladar: siNoSchema.default("Sí"),
  motivoNoIntegrado: z.string().trim().max(2000).nullable().optional(),
  codRiesgoBiblioteca: z.string().trim().max(255).nullable().optional(),
  origen: z.string().trim().max(255).optional().default("Oferta"),
});
export type CrearRiesgoOfertaBody = z.infer<typeof crearRiesgoOfertaBodySchema>;

export const actualizarRiesgoOfertaBodySchema = crearRiesgoOfertaBodySchema;
export type ActualizarRiesgoOfertaBody = z.infer<typeof actualizarRiesgoOfertaBodySchema>;

export const riesgoOfertaMutadoResponseSchema = z.object({
  idRiesgoExt: z.number().int().positive(),
  codRiesgo: z.string(),
  idEdicion: z.number().int().positive(),
  idRiesgoTrasladado: z.number().int().positive().nullable(),
  codigoRiesgoTrasladado: z.string().nullable(),
  trasladar: z.boolean(),
});
export type RiesgoOfertaMutadoResponse = z.infer<typeof riesgoOfertaMutadoResponseSchema>;

export const riesgoOfertaEliminadoResponseSchema = z.object({
  eliminado: z.literal(true),
  idRiesgoExt: z.number().int().positive(),
  idRiesgoEliminado: z.number().int().positive().nullable(),
});
export type RiesgoOfertaEliminadoResponse = z.infer<typeof riesgoOfertaEliminadoResponseSchema>;
