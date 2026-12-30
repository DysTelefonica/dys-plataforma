import { z } from "zod";
import { anexoItemSchema } from "./biblioteca.js";

/** Allowed annex extensions (lowercase), aligned with the monorepo document policy. */
export const EXTENSIONES_ANEXO: readonly string[] = [
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "xlsm",
  "xlsb",
  "ppt",
  "pptx",
  "pps",
  "ppsx",
  "txt",
  "csv",
  "rtf",
  "odt",
  "ods",
  "odp",
  "msg",
  "eml",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "bmp",
  "tif",
  "tiff",
  "zip",
  "7z",
  "rar",
  "xml",
  "mpp",
  "vsd",
  "vsdx",
  "dwg",
  "xsig",
  "yml",
];

/** Default maximum annex size in bytes (50 MB, matching `ANEXOS_MAX_MB` default). */
export const MAX_BYTES_ANEXO = 50 * 1024 * 1024;

export const ambitoAltaAnexoSchema = z.enum(["edicion", "riesgo", "accion", "plan"]);
export type AmbitoAltaAnexo = z.infer<typeof ambitoAltaAnexoSchema>;

export const renombrarAnexoBodySchema = z.object({
  titulo: z
    .string()
    .trim()
    .min(1, "El título del anexo es obligatorio.")
    .max(255, "El título del anexo no puede superar los 255 caracteres."),
});
export type RenombrarAnexoBody = z.infer<typeof renombrarAnexoBodySchema>;

export const anexoMutadoResponseSchema = z.object({
  anexo: anexoItemSchema,
  reemplazadoId: z.number().int().nullable().optional(),
});
export type AnexoMutadoResponse = z.infer<typeof anexoMutadoResponseSchema>;

export const anexoEliminadoResponseSchema = z.object({
  eliminado: z.literal(true),
  idAnexo: z.number().int(),
});
export type AnexoEliminadoResponse = z.infer<typeof anexoEliminadoResponseSchema>;

export const suministradorPublicacionSchema = z.object({
  id: z.number().int(),
  idEdicion: z.number().int(),
  idSuministrador: z.number().int(),
  nombre: z.string(),
  cif: z.string().nullable(),
  idAnexo: z.number().int().nullable(),
  anexoTitulo: z.string().nullable(),
  anexoArchivo: z.string().nullable(),
});
export type SuministradorPublicacion = z.infer<typeof suministradorPublicacionSchema>;

export const sincronizarSuministradoresResponseSchema = z.object({
  idEdicion: z.number().int(),
  insertados: z.number().int().nonnegative(),
  eliminados: z.number().int().nonnegative(),
  suministradores: z.array(suministradorPublicacionSchema),
});
export type SincronizarSuministradoresResponse = z.infer<
  typeof sincronizarSuministradoresResponseSchema
>;

export const comprobacionPublicabilidadSchema = z.object({
  clave: z.string(),
  etiqueta: z.string(),
  correcto: z.boolean(),
  detalle: z.string().nullable(),
  dispensadoPorCierre: z.boolean().default(false),
});
export type ComprobacionPublicabilidad = z.infer<typeof comprobacionPublicabilidadSchema>;

export const riesgoPublicabilidadSchema = z.object({
  idRiesgo: z.number().int(),
  codigo: z.string(),
  descripcion: z.string(),
  estado: z.string(),
  valoracion: z.string().nullable(),
  priorizacion: z.number().int().nullable(),
  retirado: z.boolean(),
  publicable: z.boolean(),
  errores: z.array(z.string()),
  checks: z.array(comprobacionPublicabilidadSchema),
});
export type RiesgoPublicabilidad = z.infer<typeof riesgoPublicabilidadSchema>;

export const bloqueoEdicionSchema = z.object({
  clave: z.string(),
  mensaje: z.string(),
});
export type BloqueoEdicion = z.infer<typeof bloqueoEdicionSchema>;

export const informePublicabilidadSchema = z.object({
  publicable: z.boolean(),
  modoCierre: z.boolean(),
  totalBloqueos: z.number().int().nonnegative(),
  bloqueosEdicion: z.array(bloqueoEdicionSchema),
  checksEdicion: z.array(comprobacionPublicabilidadSchema),
  riesgosBloqueantes: z.array(riesgoPublicabilidadSchema),
  riesgosEvaluados: z.array(riesgoPublicabilidadSchema),
  errores: z.array(z.string()),
});
export type InformePublicabilidad = z.infer<typeof informePublicabilidadSchema>;

export const tipoEventoLogPublicacionSchema = z.enum([
  "propuesta",
  "retirada_propuesta",
  "rechazo",
  "publicacion",
  "registro",
]);
export type TipoEventoLogPublicacion = z.infer<typeof tipoEventoLogPublicacionSchema>;

export const logPublicacionItemSchema = z.object({
  id: z.number().int(),
  idEdicion: z.number().int().nullable(),
  tipoEvento: tipoEventoLogPublicacionSchema,
  fechaPreparadaParaPublicar: z.string().nullable(),
  usuarioPreparadaParaPublicar: z.string().nullable(),
  fechaQuitarPropuesta: z.string().nullable(),
  usuarioQuitarPropuesta: z.string().nullable(),
  fechaPublicacion: z.string().nullable(),
  usuarioPublicacion: z.string().nullable(),
  fechaRechazoCalidad: z.string().nullable(),
  motivoRechazoCalidad: z.string().nullable(),
  fechaRegistro: z.string().nullable(),
});
export type LogPublicacionItem = z.infer<typeof logPublicacionItemSchema>;

export const correoRevisionItemSchema = z.object({
  id: z.number().int(),
  idEdicion: z.number().int().nullable(),
  fechaCorreoRevision: z.string().nullable(),
  usuarioCalidad: z.string().nullable(),
  idCorreo: z.number().int().nullable(),
});
export type CorreoRevisionItem = z.infer<typeof correoRevisionItemSchema>;

export const estadoPropuestaSchema = z.enum(["pendiente", "propuesta", "rechazada", "publicada"]);
export type EstadoPropuesta = z.infer<typeof estadoPropuestaSchema>;

export const publicacionContextoResponseSchema = z.object({
  proyecto: z.object({
    idProyecto: z.number().int(),
    proyecto: z.string(),
    nombreProyecto: z.string(),
    codigoDocumento: z.string().nullable(),
    juridica: z.string().nullable(),
    cliente: z.string().nullable(),
    responsableCalidad: z.string().nullable(),
    enUte: z.boolean(),
    cerrado: z.boolean(),
    fechaPrevistaCierre: z.string().nullable(),
    fechaCierre: z.string().nullable(),
    correoRac: z.string().nullable(),
  }),
  ediciones: z.array(
    z.object({
      idEdicion: z.number().int(),
      edicion: z.number().int(),
      fechaEdicion: z.string().nullable(),
      fechaPublicacion: z.string().nullable(),
      publicada: z.boolean(),
    }),
  ),
  edicion: z.object({
    idEdicion: z.number().int(),
    edicion: z.number().int(),
    publicada: z.boolean(),
    esEdicionActiva: z.boolean(),
    estadoPropuesta: estadoPropuestaSchema,
    fechaEdicion: z.string().nullable(),
    fechaPublicacion: z.string().nullable(),
    fechaMaxProximaPublicacion: z.string().nullable(),
    elaborado: z.string().nullable(),
    revisado: z.string().nullable(),
    aprobado: z.string().nullable(),
    entregadoACliente: z.boolean(),
    comentarios: z.string().nullable(),
    nombreArchivoInforme: z.string().nullable(),
    propuestaEsUltimaEdicion: z.boolean(),
    fechaPreparadaParaPublicar: z.string().nullable(),
    usuarioProponePublicar: z.string().nullable(),
    propuestaRechazadaFecha: z.string().nullable(),
    propuestaRechazadaMotivo: z.string().nullable(),
    usuarioCalidadRechazaPropuesta: z.string().nullable(),
    notasCalidadParaPublicar: z.string().nullable(),
    fechaUltimoCambio: z.string().nullable(),
    usuarioUltimoCambio: z.string().nullable(),
  }),
  evidenciaUte: z.object({
    requerida: z.boolean(),
    cumplida: z.boolean(),
    anexo: anexoItemSchema.nullable(),
  }),
  suministradores: z.object({
    requerida: z.boolean(),
    cumplida: z.boolean(),
    total: z.number().int().nonnegative(),
    pendientes: z.number().int().nonnegative(),
    elementos: z.array(suministradorPublicacionSchema),
  }),
  informePublicabilidad: informePublicabilidadSchema,
  historialPublicaciones: z.array(logPublicacionItemSchema),
  historialCorreosRevision: z.array(correoRevisionItemSchema),
  almacenDisponible: z.boolean(),
});
export type PublicacionContextoResponse = z.infer<typeof publicacionContextoResponseSchema>;

export const rechazarPublicacionBodySchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(1, "Debe indicar el motivo del rechazo de la propuesta.")
    .max(4000, "El motivo del rechazo no puede superar los 4000 caracteres."),
});
export type RechazarPublicacionBody = z.infer<typeof rechazarPublicacionBodySchema>;

export const guardarNotasCalidadBodySchema = z.object({
  notas: z
    .string()
    .max(8000, "Las notas de Calidad no pueden superar los 8000 caracteres.")
    .nullable()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : null;
    }),
});
export type GuardarNotasCalidadBody = z.infer<typeof guardarNotasCalidadBodySchema>;

export const publicacionMutadaResponseSchema = z.object({
  idEdicion: z.number().int(),
  edicion: z.number().int(),
  estadoPropuesta: estadoPropuestaSchema,
  fechaPreparadaParaPublicar: z.string().nullable(),
  usuarioProponePublicar: z.string().nullable(),
  propuestaRechazadaFecha: z.string().nullable(),
  propuestaRechazadaMotivo: z.string().nullable(),
  usuarioCalidadRechazaPropuesta: z.string().nullable(),
  notasCalidadParaPublicar: z.string().nullable(),
  propuestaEsUltimaEdicion: z.boolean(),
});
export type PublicacionMutadaResponse = z.infer<typeof publicacionMutadaResponseSchema>;

/** Fase 5B (`GR-115`): Calidad publishes the active edition sending the last-edition mark it loaded. */
export const publicarEdicionBodySchema = z.object({
  propuestaEsUltimaEdicion: z.boolean(),
});
export type PublicarEdicionBody = z.infer<typeof publicarEdicionBodySchema>;

export const nuevaEdicionPublicadaSchema = z.object({
  idEdicion: z.number().int(),
  edicion: z.number().int(),
});

export const publicarEdicionResponseSchema = z.object({
  idEdicion: z.number().int(),
  edicion: z.number().int(),
  fechaPublicacion: z.string(),
  esUltimaEdicion: z.boolean(),
  cerradoProyecto: z.boolean(),
  nombreArchivoInforme: z.string(),
  nuevaEdicion: nuevaEdicionPublicadaSchema.nullable(),
});
export type PublicarEdicionResponse = z.infer<typeof publicarEdicionResponseSchema>;
