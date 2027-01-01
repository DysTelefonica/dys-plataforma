/** `GET /api/solicitudes/:id`: what the summary of the Access shows. Dates have no time zone, as stored. */
export type ResumenSolicitud = {
  id: number;
  codigo: string;
  tipo: string;
  tipoNombre: string;
  /** Null if the state is not in the catalog. */
  estado: string | null;
  /** To show as it comes. Null if the state has none or is not in the catalog. */
  descripcionEstado: string | null;
  /** Box under the description, already for the profile of the person. Null if there is none; `titulo` is null in Aprobada and Rechazada. */
  avisoEstado: { titulo: string | null; texto: string } | null;
  fechaCreacion: string;
  creadaPor: string;
  /** Null when the Access shows no decision: only Desarrollo Técnico and Modificación have it. */
  decisionCalidad: string | null;
  /** Reason of the rejection by Calidad, as stored. Null when the Access does not offer it; empty without text. */
  motivoRechazo: string | null;
  /** Whether the Access offers the window of `/cambios-rechazo`, which can be empty. */
  verCambiosRechazo: boolean;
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
