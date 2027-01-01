import { z } from "zod";
import { cambiosRechazoSchema } from "./rechazo.js";

const detalleEstadoSchema = z.object({
  /** Last time it entered and left the state. Null without a record, as in the first state. */
  inicio: z.string().nullable(),
  fin: z.string().nullable(),
  cerradoPor: z.string().nullable(),
  /** Rejections in Desarrollo Técnico and Modificación, last RAC round in Validación and Revisión. */
  vueltas: z.number().nullable(),
  /** Last attachment whose stage is the name of the state. Null without one. */
  idAdjunto: z.number().nullable(),
});
export type DetalleEstado = z.infer<typeof detalleEstadoSchema>;

const estadoHistorialSchema = z.object({
  id: z.number(),
  nombre: z.string(),
  /** The one in the catalog; null if it has none. For the current state, show the one of the summary. */
  descripcion: z.string().nullable(),
  /** Total of every visit; 0 if never visited. */
  minutos: z.number(),
  /** Only for the states before the current one. */
  detalle: detalleEstadoSchema.nullable(),
});
export type EstadoHistorial = z.infer<typeof estadoHistorialSchema>;

/** Texts as stored, without escaping. */
const rechazoCalidadSchema = z.object({
  fecha: z.string().nullable(),
  autor: z.string().nullable(),
  motivo: z.string().nullable(),
  comentarios: z.string().nullable(),
  /**
   * Its own changes; the Access only shows those of the last rejection (D-CON-48). Null if none was recorded.
   * With `ilegible`, there is a record that cannot be read. Without fields, they all went back to their value.
   */
  cambios: cambiosRechazoSchema.nullable(),
});
export type RechazoCalidad = z.infer<typeof rechazoCalidadSchema>;

const envioRacSchema = z.object({
  /** The separate window of the Access titles each one with it: «v2». */
  vuelta: z.number().nullable(),
  envio: z.string().nullable(),
  recepcion: z.string().nullable(),
  usuario: z.string().nullable(),
  resultado: z.enum(["APROBADO", "COMENTARIOS", "PENDIENTE"]),
  observaciones: z.string().nullable(),
  /** Null without a document. That attachment may no longer exist: in the Access, the link does nothing. */
  idAdjunto: z.number().nullable(),
});
export type EnvioRac = z.infer<typeof envioRacSchema>;

/** `GET /api/solicitudes/:id/historial`. Dates have no time zone, as stored: Madrid local time. */
export const historialSolicitudSchema = z.object({
  tiempoCiclo: z.object({ minutos: z.number(), enCurso: z.boolean() }),
  /** Every state of the catalog, in its order. */
  estados: z.array(estadoHistorialSchema),
  /** Active or not, newest first. */
  rechazos: z.array(rechazoCalidadSchema),
  /** Last round first. */
  enviosRac: z.array(envioRacSchema),
});
export type HistorialSolicitud = z.infer<typeof historialSolicitudSchema>;
