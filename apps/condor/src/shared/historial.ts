import { z } from "zod";
import type { CambiosRechazo } from "./rechazo.js";

/** The only part of the history that the web reads for now: the summary shows it. */
export const tiempoCicloSchema = z.object({
  tiempoCiclo: z.object({ minutos: z.number(), enCurso: z.boolean() }),
});

export type DetalleEstado = {
  /** Last time it entered and left the state. Null without a record, as in the first state. */
  inicio: string | null;
  fin: string | null;
  cerradoPor: string | null;
  /** Rejections in Desarrollo Técnico and Modificación, last RAC round in Validación and Revisión. */
  vueltas: number | null;
  /** Last attachment whose stage is the name of the state. Null without one. */
  idAdjunto: number | null;
};

export type EstadoHistorial = {
  id: number;
  nombre: string;
  /** The one in the catalog; null if it has none. For the current state, show the one of the summary. */
  descripcion: string | null;
  /** Total of every visit; 0 if never visited. */
  minutos: number;
  /** Only for the states before the current one. */
  detalle: DetalleEstado | null;
};

/** Texts as stored, without escaping. */
export type RechazoCalidad = {
  fecha: string | null;
  autor: string | null;
  motivo: string | null;
  comentarios: string | null;
  /**
   * Its own changes; the Access only shows those of the last rejection (D-CON-48). Null if none was recorded.
   * With `ilegible`, there is a record that cannot be read. Without fields, they all went back to their value.
   */
  cambios: CambiosRechazo | null;
};

export type EnvioRac = {
  /** The separate window of the Access titles each one with it: «v2». */
  vuelta: number | null;
  envio: string | null;
  recepcion: string | null;
  usuario: string | null;
  resultado: "APROBADO" | "COMENTARIOS" | "PENDIENTE";
  observaciones: string | null;
  /** Null without a document. That attachment may no longer exist: in the Access, the link does nothing. */
  idAdjunto: number | null;
};

/** `GET /api/solicitudes/:id/historial`. Dates have no time zone, as stored: Madrid local time. */
export type HistorialSolicitud = z.infer<typeof tiempoCicloSchema> & {
  /** Every state of the catalog, in its order. */
  estados: EstadoHistorial[];
  /** Active or not, newest first. */
  rechazos: RechazoCalidad[];
  /** Last round first. */
  enviosRac: EnvioRac[];
};
