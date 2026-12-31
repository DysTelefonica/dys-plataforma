export type DetalleEstado = {
  /** Last time it entered and left the state. Null without a record, as in the first state. */
  inicio: string | null;
  fin: string | null;
  cerradoPor: string | null;
  /** Rejections in Desarrollo Técnico and Modificación, last RAC round in Validación and Revisión. */
  vueltas: number | null;
};

export type EstadoHistorial = {
  id: number;
  nombre: string;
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
};

export type EnvioRac = {
  /** The separate window of the Access titles each one with it: «v2». */
  vuelta: number | null;
  envio: string | null;
  recepcion: string | null;
  usuario: string | null;
  resultado: "APROBADO" | "COMENTARIOS" | "PENDIENTE";
  observaciones: string | null;
  /** Null without a document. */
  idAdjunto: number | null;
};

/** `GET /api/solicitudes/:id/historial`. Dates have no time zone, as stored: Madrid local time. */
export type HistorialSolicitud = {
  tiempoCiclo: { minutos: number; enCurso: boolean };
  /** Every state of the catalog, in its order. */
  estados: EstadoHistorial[];
  /** Active or not, newest first. */
  rechazos: RechazoCalidad[];
  /** Last round first. */
  enviosRac: EnvioRac[];
};
