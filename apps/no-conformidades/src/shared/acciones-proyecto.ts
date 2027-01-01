import { z } from "zod";
import { altaProyectoSchema } from "./alta-proyecto.js";
import type { Cambiada, NcGuardada } from "./edicion-proyecto.js";
import { textoEscrito } from "./texto.js";

/*
 * Las acciones correctivas de una no conformidad de proyecto. `POST /api/nc-proyecto/:id/acciones` lleva los tres campos
 * y responde 201 con `AccionCreada`; `PUT /api/nc-proyecto/:id/acciones/:accion`, la `base` y los `valores`, y responde
 * 200 con `NcGuardada`.
 */

export const accionSchema = z.object({
  // El Access cambia los mismos caracteres que en la descripción de una NC (ACProyectoOperaciones.cls:135-136).
  accion: altaProyectoSchema.shape.descripcion,
  /**
   * El `valor` de uno de los jefes de proyecto que se ofrecen en el alta de una NC; "" si no tiene. En auditoría, el
   * nombre de uno de los de Calidad o un `responsableEscrito`.
   */
  responsable: z.string().trim().default(""),
  notas: textoEscrito.default(""),
});
/** El que se escribe a mano: en una línea, sin caracteres que no se ven y con lo que cabe en su columna. */
export const responsableEscrito = z
  .string("Elija o escriba el responsable")
  .trim()
  .max(255, "No puede pasar de 255 caracteres")
  .regex(/^[^\p{C}\p{Zl}\p{Zp}]*$/u, "No puede llevar saltos de línea ni caracteres invisibles");
export type ValoresAccion = z.infer<typeof accionSchema>;
export type CampoAccion = keyof ValoresAccion;

/** `GET /api/nc-proyecto/:id/acciones/:accion/edicion`: lo guardado, para abrirla y mandarlo después como `base`. */
export type EdicionAccion = {
  numero: number;
  valores: ValoresAccion;
  /** Los identificadores de sus tareas, por su número. */
  tareas: number[];
  /** Cuántos tienen entre todas sus tareas. */
  documentos: number;
  replanificaciones: number;
  /** De ella, sus tareas y lo que tienen: se manda tal cual en la `base` para borrarla. */
  huella: string;
};

/** La `base` son los valores como estaban guardados al abrirla; lo que no tiene valor, "". */
export const edicionAccionSchema = z.object({
  base: z.object({ accion: z.string(), responsable: z.string(), notas: z.string() }),
  // Se comprueban campo a campo, como en el alta.
  valores: z.looseObject({}).catch({}),
});

/** Lo que se dice de cada campo que falta o no vale. */
export const MENSAJES_ACCION: Record<CampoAccion, string> = {
  accion: "Escriba la acción correctiva",
  responsable: "Elija un responsable de la lista",
  notas: "Escriba un texto",
};

/** El 400: un mensaje por cada campo que falta o no vale. */
export type RechazoAccion = { error: string; campos: Partial<Record<CampoAccion, string>> };
/** El 201: la acción creada y los estados de su NC. */
export type AccionCreada = { id: number; numero: number } & NcGuardada;
/** El 409 cuando otra persona la ha cambiado, con lo que hay ahora. */
export type AccionCambiada = Cambiada<{ valores: ValoresAccion }>;
