const utc = (dia: string) => new Date(`${dia}T00:00:00Z`);
const formato = (opciones: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", ...opciones });

const CORTA = formato({ day: "numeric", month: "short" });
const LARGA = formato({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const DIA_SEMANA = formato({ weekday: "short" });
const MES = formato({ month: "short" });

/** «16 dic». El punto de la abreviatura ("dic.") sobra en una interfaz densa. */
export const fechaCorta = (dia: string) => CORTA.format(utc(dia)).replace(".", "");
export const fechaLarga = (dia: string) => {
  const t = LARGA.format(utc(dia));
  return t.charAt(0).toUpperCase() + t.slice(1);
};
export const diaSemana = (dia: string) => DIA_SEMANA.format(utc(dia)).replace(".", "");
export const mesCorto = (dia: string) => MES.format(utc(dia)).replace(".", "");
export const numeroDia = (dia: string) => Number(dia.slice(8, 10));

/** Días de calendario de `desde` a `hasta` (negativo si es anterior). */
export const diasEntre = (desde: string, hasta: string) =>
  Math.round((utc(hasta).getTime() - utc(desde).getTime()) / 86_400_000);

/** `2026-12-16` → `16/12/26`, para la rejilla: dos cifras de año bastan en datos de 2024 a 2027. */
export const fechaNumerica = (dia: string) =>
  `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(2, 4)}`;

/** `2026-12-16` → `16/12/2026`, para los filtros. */
export const fechaNumericaLarga = (dia: string) =>
  `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
