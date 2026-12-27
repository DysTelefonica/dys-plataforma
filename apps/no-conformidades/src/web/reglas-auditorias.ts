import type { Auditorias } from "../shared/auditorias";
import {
  auditoriaSchema,
  type CampoAuditoria,
  type ValoresAuditoria,
} from "../shared/edicion-auditoria";
import { fecha } from "./definir-busqueda";

/* Las reglas de crear, cambiar y eliminar una auditoría, sin nada de React. */

export type Auditoria = Auditorias["items"][number];

export const NUEVA_AUDITORIA: ValoresAuditoria = { tipo: "", fechaInicio: "", fechaFin: "" };

/** Lo guardado, como está en los controles: es lo que se manda como `base`. */
export const valoresAuditoria = ({ tipo, inicio, fin }: Auditoria): ValoresAuditoria => ({
  tipo,
  fechaInicio: inicio ?? "",
  fechaFin: fin ?? "",
});

/** Todo lo que falta o no vale, con las reglas y los mensajes del servidor. */
export function comprobarAuditoria(
  valores: ValoresAuditoria,
): Partial<Record<CampoAuditoria, string>> {
  const { error } = auditoriaSchema.safeParse(valores);
  return Object.fromEntries((error?.issues ?? []).map((i) => [String(i.path[0]), i.message]));
}

/** Con documentos propios ya se sabe que no cambian; si los tienen sus no conformidades, lo dice el servidor. */
export function avisoDocumentos(auditoria: Auditoria | undefined): string | undefined {
  if (!auditoria || auditoria.documentos.length === 0) return undefined;
  const anio = auditoria.inicio?.slice(0, 4);
  return `Tiene documentos guardados con el nombre actual. No se puede cambiar el año ni el tipo.${anio ? ` Las fechas sí, dentro de ${anio}.` : ""}`;
}

export function preguntaAuditoria(documentos: number): string {
  const NO_VUELVE = "No se puede deshacer.";
  if (documentos === 0) return NO_VUELVE;
  return documentos === 1
    ? `Se elimina también su documento, salvo el fichero que use otro. ${NO_VUELVE}`
    : `Se eliminan también sus ${documentos} documentos, salvo los ficheros que use otro. ${NO_VUELVE}`;
}

/** Lo que se dice al grabarla. Sin `antes`, el nombre que tenía, es nueva. */
export const loHecho = (nombre: string, antes?: string) =>
  antes === undefined
    ? {
        hecho: `Auditoría ${nombre} creada.`,
        ademas: "Ya puede añadir sus documentos y sus no conformidades desde la lista.",
      }
    : {
        hecho: `Auditoría ${nombre} grabada.`,
        ademas: nombre === antes ? undefined : `Antes se llamaba ${antes}.`,
      };

/** «Auditoría externa, del 16/11/2026 al 20/11/2026». */
export const descripcionAuditoria = ({ tipo, inicio, fin }: Auditoria): string =>
  `Auditoría${tipo && ` ${tipo.toLowerCase()}`}${inicio && fin ? `, del ${fecha(inicio)} al ${fecha(fin)}` : ""}`;
