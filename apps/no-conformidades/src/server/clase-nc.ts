import type { Transaction } from "kysely";
import type { NcGuardada } from "../shared/edicion-proyecto.js";
import type { NcAuditoriaGuardada } from "../shared/escritura-nc-auditoria.js";
import type { ColumnasNc } from "./datos-proyecto.js";
import type { Database } from "./db.js";
import { guardarEstado } from "./escritura.js";
import { calculoAuditoria, calculoProyecto } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import { AUDITORIA } from "./ficha-auditoria.js";
import type { Origen } from "./ficha-comun.js";
import { PROYECTO } from "./ficha-proyecto.js";
import {
  type FilaNc,
  type FilaNcAuditoria,
  leerNcAuditoriaBloqueada,
  leerNcBloqueada,
  textoHistorialNc,
  textoHistorialNcAuditoria,
} from "./historial.js";

/*
 * Lo que cambia entre una NC de proyecto y una de auditoría al escribir en ellas lo mismo: la nota, el borrado y el
 * control de eficacia. Las citas `fichero:línea` son del código del Access.
 */

/** Las columnas que tienen las dos. */
export type FilaComun = Pick<FilaNc, keyof FilaNc & keyof FilaNcAuditoria>;

export type ClaseNc = {
  origen: Origen;
  calculo: typeof calculoProyecto;
  leer(trx: Transaction<Database>, id: number): Promise<FilaComun | undefined>;
  textoHistorial(antes: FilaComun | null, despues: FilaComun): string;
  /** Cómo se identifica en la respuesta. */
  datos(nc: FilaComun): Omit<NcGuardada | NcAuditoriaGuardada, "estadoAntes" | "estado">;
  /** Cómo se identifica en el histórico, al borrarla y al habilitarla, y cómo acaban sus títulos. */
  referencia(nc: FilaComun): string;
  deQue: string;
  /** Por qué no se puede cambiar su nota o su control de eficacia, además de por estar borrada. */
  sinNota(nc: FilaComun): string | undefined;
  sinControl(nc: FilaComun): string | undefined;
};

/** Si la original ya no existe, no tiene código y es como si no estuviera vinculada, como en la ficha. */
const vinculadaA = (nc: FilaNc, que: string) =>
  nc.codigonoconformidadasociada === null
    ? undefined
    : `Está vinculada a ${nc.codigonoconformidadasociada}: ${que} de la original y se cambia allí.`;

export const NC_PROYECTO: ClaseNc = {
  origen: PROYECTO,
  calculo: calculoProyecto,
  leer: leerNcBloqueada,
  textoHistorial: textoHistorialNc,
  datos: (nc: FilaNc) => ({ codigo: String(nc.codigonoconformidad) }),
  referencia: (nc: FilaNc) => `${nc.codigonoconformidad}\r\nIDNoConformidad: ${nc.idnoconformidad}`,
  deQue: "No Conformidad",
  // Form_FormNCProyectoNota.cls:107-127.
  sinNota: (nc: FilaNc) => vinculadaA(nc, "la nota es la"),
  sinControl: (nc: FilaNc) => vinculadaA(nc, "el control de eficacia es el"),
};

export const NC_AUDITORIA: ClaseNc = {
  origen: AUDITORIA,
  calculo: calculoAuditoria,
  leer: leerNcAuditoriaBloqueada,
  textoHistorial: textoHistorialNcAuditoria,
  datos: (nc: FilaNcAuditoria) => ({
    id: Number(nc.id),
    numero: String(nc.numero ?? ""),
    tipo: String(nc.tipo ?? ""),
  }),
  // NCaUDITORIAOperaciones.cls:334-336 y 481-482.
  referencia: (nc: FilaNcAuditoria) => `Nº ${nc.numero ?? ""}\r\nID: ${nc.id}`,
  deQue: "No Conformidad de Auditoría",
  sinNota: () => undefined,
  // NCaUDITORIAOperaciones.cls:602: quiere impedirlo, pero compara «Sí» con un booleano y no lo consigue.
  sinControl: (nc: FilaNcAuditoria) =>
    String(nc.requiereaccioncorrectiva ?? "").toLowerCase() === "no"
      ? "No requiere acciones correctivas, así que no tiene control de eficacia. Se cambia en «General»."
      : undefined,
};

/** Guarda esas columnas, con el estado al día salvo que no se pida, y devuelve cómo queda. */
export async function cambiarNc(
  trx: Transaction<Database>,
  { origen, calculo, leer }: ClaseNc,
  id: number,
  fila: ColumnasNc,
  recalcula = true,
): Promise<FilaComun> {
  await trx
    .withTables<Record<string, ColumnasNc>>()
    .updateTable(`noconformidades_legacy.${origen.nc}`)
    .set(fila)
    .where(origen.clave, "=", id)
    .execute();
  if (recalcula) await guardarEstado(trx, id, hoyEnMadrid(), origen, calculo);
  const despues = await leer(trx, id);
  if (!despues) throw new Error("Falta la no conformidad recién cambiada");
  return despues;
}

/** El 200: la NC, y su estado antes y después. */
export const guardada = (clase: ClaseNc, antes: FilaComun, despues: FilaComun) => ({
  estado: 200,
  cuerpo: {
    ...clase.datos(despues),
    estadoAntes: antes.estado as string | null,
    estado: despues.estado as string | null,
  },
});
