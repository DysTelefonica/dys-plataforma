/** Texts as stored, without escaping; null if missing. */
export type AdjuntoSolicitud = {
  id: number;
  /** Only the file: if a path was stored, its folders are left out. */
  nombre: string;
  tipo: string | null;
  etapa: string | null;
  /** Name of the state if `etapa` is its number. The Access shows any other number as «Estado ID 99». */
  etapaNombre: string | null;
  descripcion: string | null;
};

/** `GET /api/solicitudes/:id/adjuntos`, newest first. The Access shows neither the date nor the person. */
export type AdjuntosSolicitud = { adjuntos: AdjuntoSolicitud[] };
