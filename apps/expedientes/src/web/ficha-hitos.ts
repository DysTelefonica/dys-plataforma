import type { CuerpoHito } from "../shared/hitos";
import { FORMATO_IMPORTE, parseImporte } from "./ficha-edicion";

/** Los controles del alta de un hito (`Form_FormExpedienteHitos`): Descripción, Fecha, F. Fin Garantía e Importe. */
export type FormularioHito = {
  descripcion: string;
  fecha: string;
  finGarantia: string;
  importe: string;
};

export const HITO_VACIO: FormularioHito = {
  descripcion: "",
  fecha: "",
  finGarantia: "",
  importe: "",
};

/**
 * El cuerpo del `POST`, o el motivo por el que no se puede enviar. Las reglas del legacy (descripción y
 * fecha obligatorias) las comprueba el servidor y su mensaje se muestra tal cual; aquí solo se convierte
 * el importe escrito a mano.
 */
export function cuerpoHito(f: FormularioHito): { cuerpo: CuerpoHito } | { error: string } {
  const importe = parseImporte(f.importe);
  if (importe === undefined) return { error: `El importe ${FORMATO_IMPORTE}` };
  return {
    cuerpo: { descripcion: f.descripcion, fecha: f.fecha, finGarantia: f.finGarantia, importe },
  };
}

/**
 * Cuántos hitos tienen exactamente el valor `instante` de `FechaHito` (`YYYY-MM-DDTHH:MM:SS`): la baja
 * borra todos los que lo comparten y el alta sobrescribe los de la fecha escrita (a medianoche).
 */
export const hitosConFecha = (
  hitos: { instante: string | null }[],
  instante: string | null,
): number => hitos.filter((h) => h.instante === instante).length;

/** El valor de `FechaHito` que guarda el alta de un día: medianoche. */
export const instanteDelDia = (dia: string): string => `${dia}T00:00:00`;

/** La hora (`HH:MM:SS`) de un valor exacto de `FechaHito`, o `null` si es medianoche. */
export const horaDelInstante = (instante: string): string | null => {
  const hora = instante.slice(11, 19);
  return hora === "" || hora === "00:00:00" ? null : hora;
};
