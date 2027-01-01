export const o = (valor: string | null, falta = "N/A") => valor?.trim() || falta;

/** Cut from the stored text, which has no time zone: going through `Date` could change the day. */
export const fecha = (guardada: string): string =>
  guardada.slice(0, 10).split("-").reverse().join("/");

export const fechaYHora = (guardada: string): string =>
  `${fecha(guardada)} ${guardada.slice(11, 16)}`;

/** `CalcularDuracion` (`FUNCIONES UTILES.bas:989` at 26be0a2): days and hours only when there are any. */
export function duracion(total: number): string {
  const dias = Math.floor(total / 1440);
  const horas = Math.floor((total % 1440) / 60);
  return `${dias ? `${dias}d ` : ""}${horas ? `${horas}h ` : ""}${total % 60}m`;
}
