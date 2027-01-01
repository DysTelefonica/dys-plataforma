import { z } from "zod";
import {
  type EdicionAccion,
  edicionAccionSchema,
  type ValoresAccion,
} from "../shared/acciones-proyecto";
import type { BaseBorradoAccion, BaseBorradoTarea } from "../shared/borrado-acciones-proyecto";
import type { ValoresControl } from "../shared/control-eficacia";
import type { DocumentoEliminado } from "../shared/documentos-proyecto";
import { documentoSchema, riesgosExpedienteSchema } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import type { NcVinculadas } from "../shared/notas-borrado-proyecto";
import {
  type EdicionTarea,
  edicionTareaSchema,
  type ValoresTarea,
} from "../shared/tareas-proyecto";
import { escribir, pedir } from "./api";
import type { Base } from "./Detalle";

/*
 * Lo que se lee y se escribe desde la ficha de una no conformidad. Las de proyecto y las de auditoría tienen las mismas
 * rutas, cada una bajo la suya; los documentos propios de una auditoría, también.
 */

/** De qué son: un número solo es una no conformidad de proyecto. */
export type Cual = number | { base: Base | "auditorias"; id: number };

/** De la respuesta, lo que tienen igual las dos clases. */
const guardadaSchema = z.object({
  estadoAntes: z.string().nullable(),
  estado: z.string().nullable(),
  /** Lo que ha pasado con los ficheros al eliminar una acción o una tarea de auditoría. */
  aviso: z.string().nullish(),
});
const suyo = {
  documentos: z.number(),
  replanificaciones: z.number(),
  huella: z.string(),
};
const edicionAccion = z.object({
  numero: z.number(),
  valores: edicionAccionSchema.shape.base,
  tareas: z.array(z.number()),
  ...suyo,
});
const edicionTarea = z.object({
  numero: z.number(),
  accion: z.object({ id: z.number(), numero: z.number() }),
  valores: edicionTareaSchema.shape.base,
  ...suyo,
});
const eliminadoSchema = z.object({ ficheroEliminado: z.boolean(), aviso: z.string().nullable() });
const vinculadasSchema = z.object({
  items: z.array(z.object({ id: z.number(), codigo: z.string() })),
});

const de = (nc: Cual) =>
  typeof nc === "number" ? `/api/nc-proyecto/${nc}` : `/api/${nc.base}/${nc.id}`;

export const fetchEdicionAccion = (nc: Cual, accion: number, signal?: AbortSignal) =>
  pedir<EdicionAccion>(`${de(nc)}/acciones/${accion}/edicion`, edicionAccion, signal);
export const crearAccion = (me: Me, nc: Cual, valores: ValoresAccion) =>
  escribir(me, "POST", `${de(nc)}/acciones`, valores, guardadaSchema);
export const editarAccion = (
  me: Me,
  nc: Cual,
  accion: number,
  cuerpo: { base: ValoresAccion; valores: ValoresAccion },
) => escribir(me, "PUT", `${de(nc)}/acciones/${accion}`, cuerpo, guardadaSchema);
export const borrarAccion = (me: Me, nc: Cual, accion: number, base: BaseBorradoAccion) =>
  escribir(me, "DELETE", `${de(nc)}/acciones/${accion}`, { base }, guardadaSchema);

export const fetchEdicionTarea = (nc: Cual, tarea: number, signal?: AbortSignal) =>
  pedir<EdicionTarea>(`${de(nc)}/tareas/${tarea}/edicion`, edicionTarea, signal);
export type Evidencia = { fichero: File; titulo: string };
/** Con evidencia va como formulario, para que se guarde todo o nada. */
function conEvidencia(datos: object, evidencia: Evidencia | undefined) {
  if (!evidencia) return datos;
  const formulario = new FormData();
  formulario.set("datos", JSON.stringify(datos));
  formulario.set("tituloEvidencia", evidencia.titulo);
  formulario.set("evidencia", evidencia.fichero);
  return formulario;
}
export const crearTarea = (
  me: Me,
  nc: Cual,
  accion: number,
  valores: ValoresTarea,
  evidencia?: Evidencia,
) =>
  escribir(
    me,
    "POST",
    `${de(nc)}/acciones/${accion}/tareas`,
    conEvidencia(valores, evidencia),
    guardadaSchema,
  );
export const editarTarea = (
  me: Me,
  nc: Cual,
  tarea: number,
  cuerpo: { base: ValoresTarea; valores: ValoresTarea; motivo: string },
  evidencia?: Evidencia,
) =>
  escribir(me, "PUT", `${de(nc)}/tareas/${tarea}`, conEvidencia(cuerpo, evidencia), guardadaSchema);
export const borrarTarea = (me: Me, nc: Cual, tarea: number, base: BaseBorradoTarea) =>
  escribir(me, "DELETE", `${de(nc)}/tareas/${tarea}`, { base }, guardadaSchema);

export const grabarControl = (
  me: Me,
  nc: Cual,
  cuerpo: { base: ValoresControl; valores: ValoresControl },
) => escribir(me, "PUT", `${de(nc)}/control-eficacia`, cuerpo, guardadaSchema);

export const grabarNota = (me: Me, nc: Cual, cuerpo: { base: string; nota: string }) =>
  escribir(me, "PUT", `${de(nc)}/nota`, cuerpo, guardadaSchema);
export const borrarNota = (me: Me, nc: Cual, base: string) =>
  escribir(me, "DELETE", `${de(nc)}/nota`, { base }, guardadaSchema);

/** Sin `tarea`, de la no conformidad o de la auditoría. */
export function crearDocumento(
  me: Me,
  nc: Cual,
  { tarea, titulo, fichero }: { tarea: string; titulo: string; fichero: File },
) {
  const formulario = new FormData();
  formulario.set("titulo", titulo);
  formulario.set("fichero", fichero);
  const ruta = `${de(nc)}${tarea && `/tareas/${tarea}`}/documentos`;
  return escribir(me, "POST", ruta, formulario, documentoSchema);
}
export const cambiarTitulo = (
  me: Me,
  nc: Cual,
  documento: number,
  cuerpo: { base: string; titulo: string },
) => escribir(me, "PUT", `${de(nc)}/documentos/${documento}`, cuerpo, documentoSchema);
export const borrarDocumento = (me: Me, nc: Cual, documento: number, base: string) =>
  escribir<DocumentoEliminado>(
    me,
    "DELETE",
    `${de(nc)}/documentos/${documento}`,
    { base },
    eliminadoSchema,
  );

export const fetchVinculadas = (nc: number, signal?: AbortSignal) =>
  pedir<NcVinculadas>(`${de(nc)}/vinculadas`, vinculadasSchema, signal);
export const fetchRiesgos = (nc: number, signal?: AbortSignal) =>
  pedir(`${de(nc)}/riesgos`, riesgosExpedienteSchema, signal);
export const marcarBorrada = (me: Me, nc: Cual, motivo: string) =>
  escribir(me, "POST", `${de(nc)}/borrado`, { motivo }, guardadaSchema);
export const habilitar = (me: Me, nc: Cual) =>
  escribir(me, "DELETE", `${de(nc)}/borrado`, undefined, guardadaSchema);
