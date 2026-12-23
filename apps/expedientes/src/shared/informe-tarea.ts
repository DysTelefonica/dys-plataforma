import { z } from "zod";
import { esFecha, esNumerico } from "./expediente-dominio.js";

/**
 * «Informe de la tarea» (`ComandoVerInforme` de `Form_FormTareas.cls:205-264`): una tabla por tipo
 * de tarea con todas sus filas. El servidor entrega el título, las cabeceras y las celdas ya
 * formateadas (`dd/mm/aaaa`, vacío si no hay dato); la pantalla solo las pinta.
 */
export const informeTareaSchema = z.object({
  tipo: z.number().int().min(1).max(6),
  /** Día de las ventanas y de «Días para el FIN» (reloj del servidor, Europe/Madrid). */
  hoy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** La fila de título de la tabla, en mayúsculas (`ColespanArriba`). */
  titulo: z.string(),
  columnas: z.array(z.string()),
  /** Una fila por expediente (por hito en el tipo 3); cada una con una celda por columna. */
  filas: z.array(z.array(z.string())),
});
export type InformeTarea = z.infer<typeof informeTareaSchema>;

/** `yyyy-mm-dd` (con hora opcional) → `dd/mm/aaaa`; vacío si no es una fecha (`IsDate`). */
export function fechaInforme(valor: string | null | undefined): string {
  const dia = (valor ?? "").slice(0, 10);
  if (!esFecha(dia)) return "";
  const [anio, mes, d] = dia.split("-");
  return `${d}/${mes}/${anio}`;
}

const dias = (dia: string): number => Date.parse(`${dia}T00:00:00Z`) / 86_400_000;

/**
 * `Expediente.DiasParaElFin` (`classes/Expediente.cls:436-467`): `DateDiff("d", hoy, final)` con
 * `final` = la mayor entre la certificación y el fin de contrato; vacío si falta una fecha de fin
 * válida o los meses de garantía no son numéricos. Todas las fechas, `yyyy-mm-dd`.
 */
export function diasParaElFin(
  c: {
    fechafincontrato: string | null;
    garantiameses: string | number | null;
    fechacertificacion: string | null;
  },
  hoy: string,
): string {
  if (!esFecha(c.fechafincontrato) || !esNumerico(c.garantiameses)) return "";
  const fin = c.fechafincontrato as string;
  const cert = c.fechacertificacion;
  const final = esFecha(cert) && (cert as string) > fin ? (cert as string) : fin;
  return String(dias(final) - dias(hoy));
}

/**
 * `ExpedienteHito.DiasParaElFin` (`classes/ExpedienteHito.cls:24-45`): `DateDiff("d", hoy, FechaHito)`;
 * vacío si el hito no tiene fecha.
 */
export function diasParaElHito(fechahito: string | null, hoy: string): string {
  const dia = (fechahito ?? "").slice(0, 10);
  return esFecha(dia) ? String(dias(dia) - dias(hoy)) : "";
}
