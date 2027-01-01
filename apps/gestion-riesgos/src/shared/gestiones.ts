import { z } from "zod";

export const estadoGestionSchema = z.enum(["todas", "activas", "cerradas"]);
export type EstadoGestion = z.infer<typeof estadoGestionSchema>;

/** Search filters; an empty text means "no filter". */
export const filtrosGestionesSchema = z.object({
  q: z.string().trim().max(200).optional().default(""),
  estado: estadoGestionSchema.optional().default("todas"),
  responsable: z.string().trim().max(255).optional().default(""),
  calidad: z.string().trim().max(255).optional().default(""),
});
export type FiltrosGestiones = z.infer<typeof filtrosGestionesSchema>;

/** Names offered by the search filters, taken from the projects the user can see. */
export const opcionesFiltroSchema = z.object({
  responsables: z.array(z.string()),
  calidad: z.array(z.string()),
});
export type OpcionesFiltro = z.infer<typeof opcionesFiltroSchema>;

export const gestionResumenSchema = z.object({
  idProyecto: z.number().int(),
  idExpediente: z.number().int().nullable(),
  proyecto: z.string(),
  nombreProyecto: z.string(),
  juridica: z.string().nullable(),
  cliente: z.string().nullable(),
  codigoDocumento: z.string().nullable(),
  responsableCalidad: z.string().nullable(),
  elaborado: z.string().nullable(),
  cerrado: z.boolean(),
  fechaCierre: z.string().nullable(),
  fechaPrevistaCierre: z.string().nullable(),
  fechaMaxProximaPublicacion: z.string().nullable(),
  edicionActual: z.number().int().nullable(),
  idEdicionActual: z.number().int().nullable(),
  edicionActivaPublicada: z.boolean(),
  ultimaPublicada: z.object({ edicion: z.number().int(), fecha: z.string().nullable() }).nullable(),
  totalEdiciones: z.number().int(),
  riesgosActivos: z.number().int(),
  fechaUltimoCambio: z.string().nullable(),
  usuarioUltimoCambio: z.string().nullable(),
});
export type GestionResumen = z.infer<typeof gestionResumenSchema>;

export const listaGestionesSchema = z.object({
  total: z.number().int(),
  gestiones: z.array(gestionResumenSchema),
});
export type ListaGestiones = z.infer<typeof listaGestionesSchema>;

export const ultimoProyectoSchema = z.object({
  idProyecto: z.number().int().nullable(),
  proyecto: z.string().nullable(),
  nombreProyecto: z.string().nullable(),
  fecha: z.string().nullable(),
});
export type UltimoProyecto = z.infer<typeof ultimoProyectoSchema>;

export const registrarUltimoProyectoBodySchema = z.object({
  idProyecto: z.number().int().positive(),
});
