/** El día (`AAAA-MM-DD`) de un instante en Europe/Madrid. */
export const diaMadrid = (instante: Date): string =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(instante);
