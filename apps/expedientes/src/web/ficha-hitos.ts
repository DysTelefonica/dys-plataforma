import { type CuerpoHito, type HitoSustituido, respuestaSustituirSchema } from "../shared/hitos";
import { ApiError } from "./api";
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

/** Los hitos con exactamente ese valor de `FechaHito`, con lo que se enseña y se confirma al sustituirlos. */
export const seSustituyen = (
  hitos: (HitoSustituido & { instante: string | null })[],
  instante: string,
): HitoSustituido[] =>
  hitos
    .filter((h) => h.instante === instante)
    .map(({ id, descripcion, importe, finGarantia }) => ({
      id,
      descripcion,
      importe,
      finGarantia,
    }));

/** Los hitos que hay ahora si el alta se ha rechazado por no ser los confirmados; `null` con otro fallo. */
export function hitosPorConfirmar(fallo: unknown): HitoSustituido[] | null {
  if (!(fallo instanceof ApiError) || fallo.status !== 409) return null;
  return respuestaSustituirSchema.safeParse(fallo.cuerpo).data?.hitos ?? null;
}

/** Los textos de la confirmación: `cambiado` si los hitos ya no son los que se habían confirmado. */
export function preguntaSustituir(dia: string, cuantos: number, cambiado: boolean) {
  const aviso = cambiado ? "Los hitos de esa fecha han cambiado mientras confirmaba. " : "";
  if (cuantos === 0) {
    return {
      titulo: `¿Guardar el hito del ${dia}?`,
      descripcion: `${aviso}Ya no hay ninguno que sustituir: solo se guardará el nuevo.`,
      boton: "Guardar",
    };
  }
  return {
    titulo: `¿Sustituir los hitos del ${dia}?`,
    descripcion:
      cuantos > 1
        ? `${aviso}Ya hay ${cuantos} hitos con esa fecha en este expediente. Se eliminarán y se guardará el nuevo en su lugar.`
        : `${aviso}Ya hay un hito con esa fecha en este expediente. Se eliminará y se guardará el nuevo en su lugar.`,
    boton: "Sustituir",
  };
}

/** El valor de `FechaHito` que guarda el alta de un día: medianoche. */
export const instanteDelDia = (dia: string): string => `${dia}T00:00:00`;

/** La hora (`HH:MM:SS`) de un valor exacto de `FechaHito`, o `null` si es medianoche. */
export const horaDelInstante = (instante: string): string | null => {
  const hora = instante.slice(11, 19);
  return hora === "" || hora === "00:00:00" ? null : hora;
};
