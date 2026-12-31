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

/** `GET /api/solicitudes/:id/historial`. Dates have no time zone, as stored: Madrid local time. */
export type HistorialSolicitud = {
  tiempoCiclo: { minutos: number; enCurso: boolean };
  /** Every state of the catalog, in its order. */
  estados: EstadoHistorial[];
};
