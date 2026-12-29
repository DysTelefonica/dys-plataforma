import { z } from "zod";

export const alcanceTareasSchema = z.enum(["mias", "todas"]);
export type AlcanceTareas = z.infer<typeof alcanceTareasSchema>;

export const perfilTareasSchema = z.enum(["tecnico", "calidad", "administrador"]);
export type PerfilTareas = z.infer<typeof perfilTareasSchema>;

export const claveCategoriaTecnicoSchema = z.enum([
  "EDICIONESAPUNTODECADUCARSINPROPUESTA",
  "EDICIONESPROPUESTASRECHAZADAS",
  "RIESGOSACEPTADOSRECHAZADOS",
  "RIESGOSRETIRADOSRECHAZADOS",
]);
export type ClaveCategoriaTecnico = z.infer<typeof claveCategoriaTecnicoSchema>;

export const claveCategoriaCalidadSchema = z.enum([
  "EDICIONESPREPARADASPARAPUBLICAR",
  "EDICIONESCADUCADAS",
  "EDICIONESAPUNTODECADUCAR",
  "RIESGOSPENDIENTESRETIPIFICAR",
  "RIESGOSACEPTADOSPORVISAR",
  "RIESGOSRETIRADOSPORVISAR",
  "RIESGOSMATERIALIZADOSPORDECIDIR",
]);
export type ClaveCategoriaCalidad = z.infer<typeof claveCategoriaCalidadSchema>;

export const claveCategoriaTareaSchema = z.union([
  claveCategoriaTecnicoSchema,
  claveCategoriaCalidadSchema,
]);
export type ClaveCategoriaTarea = z.infer<typeof claveCategoriaTareaSchema>;

export const tipoDestinoTareaSchema = z.enum(["arbol", "ficha"]);
export type TipoDestinoTarea = z.infer<typeof tipoDestinoTareaSchema>;

export const elementoTareaSchema = z.object({
  id: z.string(),
  idProyecto: z.number().int(),
  proyecto: z.string(),
  nombreProyecto: z.string(),
  responsableCalidad: z.string().nullable(),
  idEdicion: z.number().int(),
  edicion: z.number().int(),
  idRiesgo: z.number().int().nullable(),
  codigoRiesgo: z.string().nullable(),
  idMaterializacion: z.number().int().nullable(),
  fechaReferencia: z.string().nullable(),
  diasHastaLimite: z.number().int().nullable(),
  detalle: z.string().nullable(),
  tipoDestino: tipoDestinoTareaSchema,
  rutaDestino: z.string(),
});
export type ElementoTarea = z.infer<typeof elementoTareaSchema>;

export const categoriaTareaSchema = z.object({
  clave: claveCategoriaTareaSchema,
  titulo: z.string(),
  explicacion: z.string(),
  urgente: z.boolean(),
  total: z.number().int().nonnegative(),
  elementos: z.array(elementoTareaSchema),
});
export type CategoriaTarea = z.infer<typeof categoriaTareaSchema>;

export const tareasRespuestaSchema = z.object({
  perfil: perfilTareasSchema,
  alcance: alcanceTareasSchema,
  fechaReferencia: z.string(),
  total: z.number().int().nonnegative(),
  urgentes: z.number().int().nonnegative(),
  categorias: z.array(categoriaTareaSchema),
});
export type TareasRespuesta = z.infer<typeof tareasRespuestaSchema>;

export const tareasResumenSchema = z.object({
  total: z.number().int().nonnegative(),
  urgentes: z.number().int().nonnegative(),
});
export type TareasResumen = z.infer<typeof tareasResumenSchema>;
