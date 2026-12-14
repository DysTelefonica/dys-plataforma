import type { Tipo } from "../shared/expedientes";

/** Los estados se guardan como identificadores (`EnEjecucion`); aquí su texto y su color de insignia. */
const ESTADOS: Record<string, { texto: string; clase: string }> = {
  Preoferta: { texto: "Preoferta", clase: "blu" },
  Oferta: { texto: "Oferta", clase: "blu" },
  Adjudicada: { texto: "Adjudicada", clase: "amb" },
  EnEjecucion: { texto: "En ejecución", clase: "grn" },
  EnGarantia: { texto: "En garantía", clase: "gry" },
  Cerrado: { texto: "Cerrado", clase: "gry" },
  Desestimado: { texto: "Desestimado", clase: "gry" },
  Perdido: { texto: "Perdido", clase: "gry" },
  Desconocido: { texto: "Desconocido", clase: "red" },
};

export const estadoTexto = (estado: string) => ESTADOS[estado]?.texto ?? estado;
export const estadoClase = (estado: string) => ESTADOS[estado]?.clase ?? "gry";

export const TIPO_TEXTO: Record<Tipo, string> = {
  expediente: "Expediente",
  basado: "Basado",
  acuerdo_marco: "Acuerdo marco",
};

const EUROS = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
export const euros = (importe: number) => EUROS.format(importe);
