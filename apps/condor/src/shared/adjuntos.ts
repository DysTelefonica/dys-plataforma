import { z } from "zod";

/** Texts as stored, without escaping; null if missing. */
const adjuntoSolicitudSchema = z.object({
  id: z.number(),
  /** Only the file: if a path was stored, its folders are left out. Empty if it has no name: there is no download. */
  nombre: z.string(),
  tipo: z.string().nullable(),
  etapa: z.string().nullable(),
  /** Name of the state if `etapa` is its number. The Access shows any other number as «Estado ID 99». */
  etapaNombre: z.string().nullable(),
  descripcion: z.string().nullable(),
});
export type AdjuntoSolicitud = z.infer<typeof adjuntoSolicitudSchema>;

/** `GET /api/solicitudes/:id/adjuntos`, newest first. The Access shows neither the date nor the person. */
export const adjuntosSolicitudSchema = z.object({ adjuntos: z.array(adjuntoSolicitudSchema) });
export type AdjuntosSolicitud = z.infer<typeof adjuntosSolicitudSchema>;
