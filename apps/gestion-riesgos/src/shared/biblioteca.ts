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

export const anexosRespuestaSchema = z.object({
  proyecto: cabeceraProyectoSimpleSchema,
  total: z.number().int(),
  anexos: z.array(anexoItemSchema),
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
