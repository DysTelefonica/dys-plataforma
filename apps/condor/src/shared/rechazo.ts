/** Texts as stored, without escaping. Null where the Access writes «(Vacío)». */
export type CampoCambiado = {
  /** Label of the Access or, if it has none, the stored name. */
  campo: string;
  antes: string | null;
  despues: string | null;
  /** Last person who changed this field, and when. */
  modificadoPor: string | null;
  fecha: string | null;
};

/** `GET /api/solicitudes/:id/cambios-rechazo`: what the técnico changed after the last rejection by Calidad. Those of the previous ones are in the history. */
export type CambiosRechazo = {
  /** Person and date of the latest of the changes below. The Access gives the first one (D-CON-47). */
  modificadoPor: string | null;
  fecha: string | null;
  /** Always the two of the Access, in its order, even without changes. */
  bloques: { nombre: string; campos: CampoCambiado[] }[];
  /** There is a stored record, but it cannot be read. */
  ilegible: boolean;
};
