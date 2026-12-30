import { z } from "zod";

export const bibliotecaItemSchema = z.object({
  idRiesgoTipo: z.number().int(),
  codigo: z.string(),
  tipo: z.string().nullable(),
  familia: z.string().nullable(),
  descripcion: z.string(),
  usuario: z.string().nullable(),
  fechaAlta: z.string().nullable(),
  fechaModificacion: z.string().nullable(),
  activo: z.boolean(),
});
export type BibliotecaItem = z.infer<typeof bibliotecaItemSchema>;

export const bibliotecaRespuestaSchema = z.object({
  total: z.number().int(),
  familias: z.array(z.string()),
  elementos: z.array(bibliotecaItemSchema),
});
export type BibliotecaRespuesta = z.infer<typeof bibliotecaRespuestaSchema>;

export const bibliotecaActivoSchema = z.enum(["Sí", "No"]);
export type BibliotecaActivo = z.infer<typeof bibliotecaActivoSchema>;

export const crearBibliotecaBodySchema = z.object({
  familia: z.string().trim().min(1, "La familia es obligatoria.").max(255),
  descripcion: z.string().trim().min(1, "La descripción es obligatoria.").max(4000),
  tipo: z.string().trim().max(255).nullable().optional(),
  activo: bibliotecaActivoSchema.optional().default("Sí"),
});
export type CrearBibliotecaBody = z.infer<typeof crearBibliotecaBodySchema>;

export const actualizarBibliotecaBodySchema = z.object({
  familia: z.string().trim().min(1, "La familia es obligatoria.").max(255),
  descripcion: z.string().trim().min(1, "La descripción es obligatoria.").max(4000),
  tipo: z.string().trim().max(255).nullable().optional(),
  activo: bibliotecaActivoSchema,
});
export type ActualizarBibliotecaBody = z.infer<typeof actualizarBibliotecaBodySchema>;

export const bibliotecaUsoProyectoSchema = z.object({
  idProyecto: z.number().int(),
  proyecto: z.string(),
  nombreProyecto: z.string(),
  riesgos: z.number().int().nonnegative(),
});
export type BibliotecaUsoProyecto = z.infer<typeof bibliotecaUsoProyectoSchema>;

export const bibliotecaUsoRespuestaSchema = z.object({
  idRiesgoTipo: z.number().int(),
  codigo: z.string(),
  esReservadoRetipificacion: z.boolean(),
  usadoEnRiesgos: z.number().int().nonnegative(),
  proyectos: z.array(bibliotecaUsoProyectoSchema),
});
export type BibliotecaUsoRespuesta = z.infer<typeof bibliotecaUsoRespuestaSchema>;

export const bibliotecaEliminadoRespuestaSchema = z.object({
  eliminado: z.literal(true),
  idRiesgoTipo: z.number().int(),
  codigo: z.string(),
});
export type BibliotecaEliminadoRespuesta = z.infer<typeof bibliotecaEliminadoRespuestaSchema>;

export const ambitoAnexoSchema = z.enum(["todos", "proyecto", "edicion", "riesgo", "accion"]);
export type AmbitoAnexo = z.infer<typeof ambitoAnexoSchema>;

export const ambitoAnexoItemSchema = z.enum(["proyecto", "edicion", "riesgo", "accion"]);
export type AmbitoAnexoItem = z.infer<typeof ambitoAnexoItemSchema>;

export const anexoItemSchema = z.object({
  idAnexo: z.number().int(),
  idProyecto: z.number().int().nullable(),
  idEdicion: z.number().int().nullable(),
  edicion: z.number().int().nullable(),
  idRiesgo: z.number().int().nullable(),
  codigoRiesgo: z.string().nullable(),
  idAccionMitigacion: z.number().int().nullable(),
  idAccionContingencia: z.number().int().nullable(),
  ambito: ambitoAnexoItemSchema,
  fechaAnexo: z.string().nullable(),
  titulo: z.string(),
  nombreArchivo: z.string().nullable(),
  evidenciaUte: z.boolean(),
  evidenciaSuministrador: z.boolean(),
});
export type AnexoItem = z.infer<typeof anexoItemSchema>;

export const cabeceraProyectoSimpleSchema = z.object({
  idProyecto: z.number().int(),
  proyecto: z.string(),
  nombreProyecto: z.string(),
});
export type CabeceraProyectoSimple = z.infer<typeof cabeceraProyectoSimpleSchema>;

export const accionAnexoDestinoSchema = z.object({
  tipo: z.enum(["PM", "PC"]),
  idAccion: z.number().int(),
  codigo: z.string(),
  descripcion: z.string(),
});
export type AccionAnexoDestino = z.infer<typeof accionAnexoDestinoSchema>;

export const riesgoAnexoDestinoSchema = z.object({
  idRiesgo: z.number().int(),
  codigo: z.string(),
  descripcion: z.string(),
  acciones: z.array(accionAnexoDestinoSchema),
});
export type RiesgoAnexoDestino = z.infer<typeof riesgoAnexoDestinoSchema>;

export const anexosRespuestaSchema = z.object({
  proyecto: cabeceraProyectoSimpleSchema,
  total: z.number().int(),
  anexos: z.array(anexoItemSchema),
  edicionActiva: z
    .object({
      idEdicion: z.number().int(),
      edicion: z.number().int(),
      publicada: z.boolean(),
    })
    .nullable()
    .optional(),
  proyectoCerrado: z.boolean().optional(),
  puedeEditar: z.boolean().optional(),
  almacenDisponible: z.boolean().optional(),
  riesgosEdicionActiva: z.array(riesgoAnexoDestinoSchema).optional(),
});
export type AnexosRespuesta = z.infer<typeof anexosRespuestaSchema>;

export const cambioItemSchema = z.object({
  idCambio: z.number().int(),
  idProyecto: z.number().int(),
  edicionInicial: z.number().int().nullable(),
  edicionFinal: z.number().int(),
  riesgo: z.string().nullable(),
  nombreCampo: z.string().nullable(),
  descripcion: z.string().nullable(),
  fechaRegistro: z.string().nullable(),
});
export type CambioItem = z.infer<typeof cambioItemSchema>;

export const cambiosRespuestaSchema = z.object({
  proyecto: cabeceraProyectoSimpleSchema,
  total: z.number().int(),
  cambios: z.array(cambioItemSchema),
});
export type CambiosRespuesta = z.infer<typeof cambiosRespuestaSchema>;
