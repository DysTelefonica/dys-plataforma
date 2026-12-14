const DIA_MADRID = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Madrid",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** El día natural (YYYY-MM-DD) en Madrid del instante dado: el «hoy» de las ventanas de aviso. */
export const hoyEnMadrid = (ahora: Date): string => DIA_MADRID.format(ahora);

/** `YYYY-MM-DD` más `dias` días de calendario. */
export function sumarDias(dia: string, dias: number): string {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
