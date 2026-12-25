const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/**
 * Fecha para mostrar en pantalla («24 dic 2026»). Admite una fecha sola (`AAAA-MM-DD`, que no se
 * desplaza por huso horario) o un instante ISO, que se lleva al huso del servicio.
 */
export function fechaCorta(valor: string | null | undefined): string {
  if (!valor) return "";
  const sola = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (sola) return texto(Number(sola[3]), Number(sola[2]), Number(sola[1]));
  const instante = new Date(valor);
  if (Number.isNaN(instante.getTime())) return valor;
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Madrid",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).formatToParts(instante);
  const de = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value);
  return texto(de("day"), de("month"), de("year"));
}

function texto(dia: number, mes: number, anio: number): string {
  return `${dia} ${MESES[mes - 1] ?? ""} ${anio}`;
}
