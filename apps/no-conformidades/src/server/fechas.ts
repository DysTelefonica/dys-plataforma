// `sv-SE` da la fecha como AAAA-MM-DD.
const DIA_EN_MADRID = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });

/** El día de hoy en Madrid, AAAA-MM-DD: el que pide el cálculo del estado. */
export const hoyEnMadrid = (): string => DIA_EN_MADRID.format(new Date());

const HORA_EN_MADRID = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Madrid",
  dateStyle: "short",
  timeStyle: "medium",
});

/** El día y la hora en Madrid, `AAAA-MM-DD HH:MM:SS`. */
export const ahoraEnMadrid = (): string => HORA_EN_MADRID.format(new Date());
