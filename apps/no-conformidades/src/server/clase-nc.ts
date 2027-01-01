import { ahoraEnMadrid } from "@dys/correos";
import type { Kysely, RawBuilder, Transaction } from "kysely";
import type { PersonaElegible } from "../shared/alta-proyecto.js";
import type { NcGuardada } from "../shared/edicion-proyecto.js";
import type { NcAuditoriaGuardada } from "../shared/escritura-nc-auditoria.js";
import { type ColumnasNc, leerDeCalidad, leerOpciones } from "./datos-proyecto.js";
import type { Database } from "./db.js";
import { guardarEstado } from "./escritura.js";
import { calculoAuditoria, calculoProyecto } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import { AUDITORIA, FALTA_GENERAL_AUDITORIA } from "./ficha-auditoria.js";
import type { Origen } from "./ficha-comun.js";
import { FALTA_GENERAL, PROYECTO } from "./ficha-proyecto.js";
import { DOCUMENTOS_AUDITORIA } from "./fichero-auditoria.js";
import { type ClaseDocumentos, DOCUMENTOS_PROYECTO } from "./fichero-proyecto.js";
import {
  type FilaAccion,
  type FilaNc,
  type FilaNcAuditoria,
  type FilaTarea,
  leerNcAuditoriaBloqueada,
  leerNcBloqueada,
  textoHistorialAccion,
  textoHistorialAccionAuditoria,
  textoHistorialNc,
  textoHistorialNcAuditoria,
  textoHistorialTarea,
  textoHistorialTareaAuditoria,
} from "./historial.js";

/*
 * Lo que cambia entre una NC de proyecto y una de auditoría al escribir en ellas lo mismo: la nota, el borrado, el
 * control de eficacia, las acciones, las tareas y los documentos. Las citas `fichero:línea` son del código del Access.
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
  /** Por qué no se pueden cambiar sus acciones y sus tareas, o los documentos de la NC y de sus tareas. */
  sinAcciones(nc: FilaComun): string | undefined;
  sinDocumentos(nc: FilaComun): string | undefined;
  /**
   * Lo que se puede cambiar en una borrada, confirmándolo. «acciones»: añadir y eliminar acciones y tareas, y los
   * documentos de estas; «documentos»: añadir uno a la NC.
   */
  enBorrada: readonly ("nota" | "control" | "acciones" | "documentos")[];
  /** Una tarea terminada no se puede quedar sin documentos, tampoco confirmándolo. */
  exigeEvidencia: boolean;
  /** Su código o su número. */
  nombre(nc: FilaComun): string;
  documentos: ClaseDocumentos;
  /** A la NC «n» le falta algún dato general: hacen falta todos para añadir acciones y tareas. */
  faltaGeneral: RawBuilder<boolean>;
  /** Los responsables que se ofrecen en una acción o en una tarea. */
  responsables(db: Kysely<Database>): Promise<PersonaElegible[]>;
  /** También se puede escribir uno que no se ofrezca. */
  responsableLibre: boolean;
  /** El responsable que se propone en sus acciones, si es obligatorio poner uno. */
  responsablePropuesto(nc: FilaComun): string | undefined;
  /** La fecha de una acción nueva. */
  fechaAccion(): string | null;
  textoAccion(antes: FilaAccion | null, despues: FilaAccion, verbo?: "Eliminación"): string;
  textoTarea(antes: FilaTarea | null, despues: FilaTarea, verbo?: "Eliminación"): string;
  /** El histórico de una acción lleva su estado ya calculado. */
  anotaEstadoAccion: boolean;
  /** Una replanificación guarda además el máximo de las fechas previstas de la NC. */
  guardaMaximos: boolean;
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
  sinAcciones: ({ codigonoconformidadasociada: original }: FilaNc) =>
    original === null
      ? undefined
      : `Está vinculada a ${original}: las acciones y tareas son las de la original y se cambian allí.`,
  // D-43; Form_FormNCProyectoDocumentos.cls:40-44 y 129-137.
  sinDocumentos: ({ codigonoconformidadasociada: original }: FilaNc) =>
    original === null
      ? undefined
      : `Está vinculada a ${original}: los documentos son los de la original y se cambian allí.`,
  // Form_FormNCProyecto.cls:376-379.
  enBorrada: [],
  // DocumentoProyectoOperaciones.cls:38-43.
  exigeEvidencia: true,
  nombre: (nc: FilaNc) => String(nc.codigonoconformidad),
  documentos: DOCUMENTOS_PROYECTO,
  faltaGeneral: FALTA_GENERAL,
  // Los jefes de proyecto (FuncionesGenerales.bas:1763).
  responsables: async (db) => (await leerOpciones(db)).jefes,
  // Se guarda el usuario de red del elegido: sin él, no hay nada que guardar (Form_FormNCProyectoAC.cls:247 y
  // Form_FormNCProyectoAR.cls:422).
  responsableLibre: false,
  responsablePropuesto: () => undefined,
  fechaAccion: ahoraEnMadrid,
  textoAccion: textoHistorialAccion,
  textoTarea: textoHistorialTarea,
  // ACProyectoOperaciones.cls:193, 226 y 238: se anota antes de recalcular, así que un alta queda sin estado.
  anotaEstadoAccion: false,
  guardaMaximos: true,
};

const sinAccion = (nc: FilaNcAuditoria) =>
  String(nc.requiereaccioncorrectiva ?? "").toLowerCase() === "no";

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
    sinAccion(nc)
      ? "No requiere acciones correctivas, así que no tiene control de eficacia. Se cambia en «General»."
      : undefined,
  // El Access cierra su pestaña, la única entrada a ellas (FuncionesGenerales.bas:2186-2189): tampoco se cambian las que
  // ya tuviera.
  sinAcciones: (nc: FilaNcAuditoria) =>
    sinAccion(nc)
      ? "No requiere acciones correctivas: no se pueden añadir ni cambiar. Se cambia en «General»."
      : undefined,
  sinDocumentos: () => undefined,
  // Solo lo mira para editar una acción o una tarea (Form_FormNCAuditoriaAC.cls:135 y Form_FormNCAuditoriaAR.cls:135) y
  // para cambiar o eliminar un documento de la NC (Form_FormNCAuditoriaDocumentos.cls:296 y 431).
  enBorrada: ["nota", "control", "acciones", "documentos"],
  // DocumentoAuditoriaOperaciones.cls:148-182 no lo mira.
  exigeEvidencia: false,
  nombre: (nc: FilaNcAuditoria) => String(nc.numero ?? ""),
  documentos: DOCUMENTOS_AUDITORIA,
  faltaGeneral: FALTA_GENERAL_AUDITORIA,
  // Los de Calidad, por su nombre (FuncionesGenerales.bas:2830-2850).
  responsables: async (db) => (await leerDeCalidad(db)).rows,
  // Form_FormNCAuditoriaAC.cls:235 y Form_FormNCAuditoriaAR.cls:409.
  responsableLibre: true,
  // ACAuditoriaOperaciones.cls:82-85 y Form_FormNCAuditoriaAC.cls:60-62.
  responsablePropuesto: (nc: FilaNcAuditoria) => String(nc.responsableimplantacion ?? ""),
  // Nadie le da valor.
  fechaAccion: () => null,
  textoAccion: textoHistorialAccionAuditoria,
  textoTarea: textoHistorialTareaAuditoria,
  // ACAuditoriaOperaciones.cls:172-180 y 209-216.
  anotaEstadoAccion: true,
  guardaMaximos: false,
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
