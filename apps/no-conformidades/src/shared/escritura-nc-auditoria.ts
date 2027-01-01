import { z } from "zod";
import { altaProyectoSchema, MENSAJES_ALTA, type PersonaElegible } from "./alta-proyecto.js";
import { TIPOS_NC, type TipoNcAuditoria } from "./auditorias.js";
import { textoEscrito } from "./texto.js";

/*
 * El alta y la edición de los datos generales de una no conformidad de auditoría. Su nota, su marca de borrada, su
 * control de eficacia, sus acciones, sus tareas y sus documentos usan los contratos de las de proyecto. Donde estos
 * responden `NcGuardada`, aquí es `NcAuditoriaGuardada`.
 */

/** Lo que se dice de cada campo que falta o no vale. */
export const MENSAJES_NC_AUDITORIA = {
  tipo: "Elija el tipo",
  requiereAccion: "Diga si requiere acciones correctivas",
  motivoNoAccion: "Escriba el motivo de que no requiera acciones correctivas",
  descripcion: MENSAJES_ALTA.descripcion,
  causa: MENSAJES_ALTA.causa,
  puntoNorma: "Elija o escriba el punto de la norma",
  responsable: "Elija el responsable de la implantación",
  requiereControlEficacia: MENSAJES_ALTA.requiereControlEficacia,
  motivoNoRequiereControlEficacia: MENSAJES_ALTA.motivoNoRequiereControlEficacia,
  fechaPrevistaControlEficacia: MENSAJES_ALTA.fechaPrevistaControlEficacia,
  controlEficacia: MENSAJES_ALTA.controlEficacia,
  fechaApertura: MENSAJES_ALTA.fechaApertura,
};
export type CampoNcAuditoria = keyof typeof MENSAJES_NC_AUDITORIA;

const comunes = altaProyectoSchema.shape;
/** De una lista o escrito a mano: el Access admite las dos cosas. */
const libre = textoEscrito.min(1).max(255);

/** `POST /api/auditorias/:id/nc`: el alta en la auditoría `:id`. */
export const altaNcAuditoriaSchema = z
  .object({
    tipo: z.enum(TIPOS_NC),
    requiereAccion: z.enum(["Sí", "No"]),
    /** Solo se guarda con «No». */
    motivoNoAccion: textoEscrito.optional(),
    descripcion: comunes.descripcion,
    causa: comunes.causa,
    puntoNorma: libre,
    /** Se guarda el nombre: el `valor` de una de las personas que se ofrecen, u otro. */
    responsable: libre,
    requiereControlEficacia: comunes.requiereControlEficacia,
    motivoNoRequiereControlEficacia: comunes.motivoNoRequiereControlEficacia,
    fechaPrevistaControlEficacia: comunes.fechaPrevistaControlEficacia,
    controlEficacia: comunes.controlEficacia,
    fechaApertura: comunes.fechaApertura,
  } satisfies Record<CampoNcAuditoria, z.ZodType>)
  // Los tres, también si falla otro campo: se dice todo a la vez.
  .refine((a) => a.requiereAccion !== "No" || a.motivoNoAccion, {
    path: ["motivoNoAccion"],
    error: MENSAJES_NC_AUDITORIA.motivoNoAccion,
    when: () => true,
  })
  .refine((a) => a.requiereControlEficacia !== "No" || a.motivoNoRequiereControlEficacia, {
    path: ["motivoNoRequiereControlEficacia"],
    error: MENSAJES_NC_AUDITORIA.motivoNoRequiereControlEficacia,
    when: () => true,
  })
  .refine((a) => a.requiereAccion !== "No" || a.requiereControlEficacia !== "Sí", {
    path: ["requiereControlEficacia"],
    error: "Si no requiere acciones correctivas no puede requerir control de eficacia",
    when: () => true,
  });

/** El 400: un mensaje por cada campo que falta o no vale. */
export type RechazoNcAuditoria = {
  error: string;
  campos: Partial<Record<CampoNcAuditoria, string>>;
};
/** El 201: la no conformidad creada. */
export type NcAuditoriaCreada = { id: number; numero: string; tipo: string };
/** El 200 de los demás cambios. Los estados, con el código que se guarda. */
export type NcAuditoriaGuardada = NcAuditoriaCreada & {
  estadoAntes: string | null;
  estado: string | null;
};

/** El 201 de una acción o de una tarea: su identificador y su número, y de la NC, el tipo y los estados. */
export type AccionAuditoriaCreada = { id: number; numero: number } & Omit<
  NcAuditoriaGuardada,
  "id" | "numero"
>;

/**
 * El 200 al borrar una acción o una tarea. `aviso` dice qué documentos de los que se conservan no tenían fichero y de
 * cuáles no se ha podido quitar el original de la carpeta de su tarea.
 */
export type AccionAuditoriaBorrada = NcAuditoriaGuardada & { aviso: string | null };
/** El 200 de la edición. `aviso`, lo mismo si con el número cambian de carpeta sus documentos y los de sus tareas. */
export type NcAuditoriaEditada = AccionAuditoriaBorrada;

/** `GET /api/nc-auditoria/alta/opciones`. */
export type OpcionesAltaNcAuditoria = {
  tipos: { valor: TipoNcAuditoria; nombre: string }[];
  puntosNorma: string[];
  responsables: PersonaElegible[];
};

/** Los campos del alta como están guardados; lo que no tiene valor, "". */
export type ValoresNcAuditoria = Record<CampoNcAuditoria, string>;

/** `GET /api/nc-auditoria/:id/edicion`. */
export type EdicionNcAuditoria = {
  /** El año y el tipo de la auditoría: `2026_Interna`. */
  auditoria: string;
  numero: string;
  valores: ValoresNcAuditoria;
};

/** `PUT /api/nc-auditoria/:id`: los `valores` que dio la edición al abrirla y los que se quieren guardar. */
export const edicionNcAuditoriaSchema = z.object({
  base: z.record(altaNcAuditoriaSchema.keyof(), z.string()),
  // Se comprueban campo a campo, como en el alta.
  valores: z.looseObject({}).catch({}),
  /** El que se ha ofrecido y confirmado, si al cambiar de tipo el suyo ya lo tenía otra. */
  numero: z.string().optional(),
});

/** El 409 si, al cambiar de tipo, otra tiene ya su número: `numero` es el siguiente libre, que hay que confirmar. */
export type NumeroRepetido = { error: string; codigo: "numero-repetido"; numero: string };
