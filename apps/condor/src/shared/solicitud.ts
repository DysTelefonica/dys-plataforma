import { z } from "zod";

/** `GET /api/solicitudes/:id`: what the summary of the Access shows. Dates have no time zone, as stored. */
export const resumenSolicitudSchema = z.object({
  id: z.number(),
  codigo: z.string(),
  tipo: z.string(),
  tipoNombre: z.string(),
  /** Null if the state is not in the catalog. */
  estado: z.string().nullable(),
  /** To show as it comes. Null if the state has none or is not in the catalog. */
  descripcionEstado: z.string().nullable(),
  /** Box under the description, already for the profile of the person. Null if there is none; `titulo` is null in Aprobada and Rechazada. */
  avisoEstado: z.object({ titulo: z.string().nullable(), texto: z.string() }).nullable(),
  fechaCreacion: z.string(),
  creadaPor: z.string(),
  /** Null when the Access shows no decision: only Desarrollo Técnico and Modificación have it. */
  decisionCalidad: z.string().nullable(),
  /** Reason of the rejection by Calidad, as stored. Null when the Access does not offer it; empty without text. */
  motivoRechazo: z.string().nullable(),
  /** Whether the Access offers the window of `/cambios-rechazo`, which can be empty. */
  verCambiosRechazo: z.boolean(),
  /** `codigo` is null if the no conformidad is not found. */
  ncAsociada: z.object({ id: z.number(), codigo: z.string().nullable() }).nullable(),
  codigoExpediente: z.string().nullable(),
  nemotecnico: z.string().nullable(),
  contratistas: z.array(z.string()),
  subsuministradores: z.array(z.string()),
  responsableTecnico: z.string().nullable(),
  responsableCalidad: z.string().nullable(),
  rechazada: z.boolean(),
  /** Null if it is not rejected or its rejection left no record. */
  rechazo: z.object({ fecha: z.string(), usuario: z.string(), motivo: z.string() }).nullable(),
  /** Linked sub-supplier petition; the lowest number if there are several. */
  idPeticion: z.number().nullable(),
});
export type ResumenSolicitud = z.infer<typeof resumenSolicitudSchema>;
