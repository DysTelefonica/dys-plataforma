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
export type FilaExpediente = {
  id: number;
  codigo: string | null;
  nemotecnico: string | null;
  fechaInicio: string | null;
  fechaFin: string | null;
  /** Project manager; with several, the one with the lowest user id. */
  responsableTecnico: string | null;
  /** With several, the one with the lowest id. */
  rac: string | null;
};

/** `GET /api/expedientes/:id`: what the record of the Access shows. Values as stored, or null. */
export type FichaExpediente = FilaExpediente & {
  titulo: string | null;
  codigoLargo: string | null;
  codigoActividad: string | null;
  contratistas: string[];
  subcontratistas: string[];
  responsableCalidad: string | null;
  fechaFinGarantia: string | null;
};

/** One page of rows; `total` counts every page. */
export type RespuestaExpedientes = { filas: FilaExpediente[]; total: number };
