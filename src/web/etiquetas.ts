import { ESTADO_TEXTO } from "../shared/estados";
import type { Tipo } from "../shared/expedientes";

const CLASES: Record<string, string> = {
  PreOferta: "blu",
  Oferta: "blu",
  Adjudicada: "amb",
  Ejecución: "grn",
  Garantía: "gry",
  Cerrado: "gry",
  Desestimado: "gry",
  Perdido: "gry",
  NoAPlica: "gry",
  Desconocido: "red",
};

/** El valor guardado en `tbexpedientes.estado` (un título del legacy, o NULL) y su texto. */
export const estadoTexto = (estado: string | null) =>
  estado === null ? "—" : ((ESTADO_TEXTO as Readonly<Record<string, string>>)[estado] ?? estado);
export const estadoClase = (estado: string) => CLASES[estado] ?? "gry";

export const TIPO_TEXTO: Record<Tipo, string> = {
  expediente: "Expediente",
  basado: "Basado",
  acuerdo_marco: "Acuerdo marco",
};

const EUROS = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
export const euros = (importe: number) => EUROS.format(importe);
