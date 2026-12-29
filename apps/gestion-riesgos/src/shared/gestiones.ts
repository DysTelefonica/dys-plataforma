import { z } from "zod";

export const estadoGestionSchema = z.enum(["todas", "activas", "cerradas"]);
export type EstadoGestion = z.infer<typeof estadoGestionSchema>;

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
