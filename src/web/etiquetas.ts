import { ESTADO_TEXTO, type Tipo } from "../shared/expedientes";

const CLASES: Record<string, string> = {
  Preoferta: "blu",
  Oferta: "blu",
  Adjudicada: "amb",
  EnEjecucion: "grn",
  EnGarantia: "gry",
  Cerrado: "gry",
  Desestimado: "gry",
  Perdido: "gry",
  Desconocido: "red",
};

export const estadoTexto = (estado: string) => ESTADO_TEXTO[estado] ?? estado;
export const estadoClase = (estado: string) => CLASES[estado] ?? "gry";

export const TIPO_TEXTO: Record<Tipo, string> = {
  expediente: "Expediente",
  basado: "Basado",
  acuerdo_marco: "Acuerdo marco",
};

const EUROS = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
export const euros = (importe: number) => EUROS.format(importe);
