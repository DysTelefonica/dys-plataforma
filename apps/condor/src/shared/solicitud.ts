/** `GET /api/solicitudes/:id`: what the summary of the Access shows. Dates have no time zone, as stored. */
export type ResumenSolicitud = {
  id: number;
  codigo: string;
  tipo: string;
  tipoNombre: string;
  /** Null if the state is not in the catalog. */
  estado: string | null;
  fechaCreacion: string;
  creadaPor: string;
  /** Null when the Access shows no decision: only Desarrollo Técnico and Modificación have it. */
  decisionCalidad: string | null;
  /** `codigo` is null if the no conformidad is not found. */
  ncAsociada: { id: number; codigo: string | null } | null;
  codigoExpediente: string | null;
  nemotecnico: string | null;
  contratistas: string[];
  subsuministradores: string[];
  responsableTecnico: string | null;
  responsableCalidad: string | null;
  rechazada: boolean;
  /** Null if it is not rejected or its rejection left no record. */
  rechazo: { fecha: string; usuario: string; motivo: string } | null;
  /** Linked sub-supplier petition; the lowest number if there are several. */
  idPeticion: number | null;
};
