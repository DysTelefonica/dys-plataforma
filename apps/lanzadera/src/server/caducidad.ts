const DIA_DE_MADRID = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });

/** El día natural de Madrid, como número de días: restar dos no depende de la hora ni de los cambios de hora. */
const dia = (momento: Date) => Date.parse(DIA_DE_MADRID.format(momento)) / 86_400_000;

/**
 * Cuántos días naturales le quedan a una contraseña de la web. 0: hoy es el último y todavía vale; negativo: caducó hace
 * esos días; `null`: no caduca, porque no hay plazo o la persona está exenta. Se calcula cada vez y no se guarda: cambiar
 * el plazo no obliga a tocar ninguna fila.
 */
export function diasHastaCaducar(p: {
  /** Cuándo se fijó (`contrasena_desde`). */
  desde: Date;
  ahora: Date;
  plazoDias: number | undefined;
  nuncaCaduca: boolean;
}): number | null {
  if (p.plazoDias === undefined || p.nuncaCaduca) return null;
  return dia(p.desde) + p.plazoDias - dia(p.ahora);
}
