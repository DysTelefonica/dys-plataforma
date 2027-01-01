export type Requisito = {
  /** Stable; the text can change. */
  clave: string;
  texto: string;
  /** `manual`: nobody checks it, neither here nor in the Access. */
  estado: "cumplido" | "pendiente" | "manual";
};

/** `GET /api/solicitudes/:id/requisitos`: those of the current state, in order. Empty if the Access shows none. */
export type RequisitosSolicitud = { requisitos: Requisito[] };
