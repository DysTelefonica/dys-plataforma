// `sv-SE` da la fecha como AAAA-MM-DD.
const DIA_EN_MADRID = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });

/** El día de hoy en Madrid, AAAA-MM-DD: el que pide el cálculo del estado. */
export const hoyEnMadrid = (): string => DIA_EN_MADRID.format(new Date());
