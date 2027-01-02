import { z } from "zod";
import { busqueda, numero, paginacion } from "./solicitudes.js";

/** Query of `GET /api/expedientes`. Strict: an unknown parameter is rejected, never ignored. */
export const consultaExpedientesSchema = z.strictObject({
  q: busqueda,
  responsableCalidad: numero.optional(),
  jefeProyecto: numero.optional(),
  ...paginacion,
});
export type ConsultaExpedientes = z.infer<typeof consultaExpedientesSchema>;

/** Values as stored, or null. Dates have no time zone. */
const filaExpedienteSchema = z.object({
  id: z.number(),
  codigo: z.string().nullable(),
  nemotecnico: z.string().nullable(),
  fechaInicio: z.string().nullable(),
  fechaFin: z.string().nullable(),
  /** Project manager; with several, the one with the lowest user id. */
  responsableTecnico: z.string().nullable(),
  /** With several, the one with the lowest id. */
  rac: z.string().nullable(),
});
export type FilaExpediente = z.infer<typeof filaExpedienteSchema>;

/** `GET /api/expedientes/:id`: what the record of the Access shows. Values as stored, or null. */
export const fichaExpedienteSchema = filaExpedienteSchema.extend({
  titulo: z.string().nullable(),
  codigoLargo: z.string().nullable(),
  codigoActividad: z.string().nullable(),
  contratistas: z.array(z.string()),
  subcontratistas: z.array(z.string()),
  responsableCalidad: z.string().nullable(),
  fechaFinGarantia: z.string().nullable(),
});
export type FichaExpediente = z.infer<typeof fichaExpedienteSchema>;

/** One page of rows; `total` counts every page. */
export const respuestaExpedientesSchema = z.object({
  filas: z.array(filaExpedienteSchema),
  total: z.number(),
});
export type RespuestaExpedientes = z.infer<typeof respuestaExpedientesSchema>;
