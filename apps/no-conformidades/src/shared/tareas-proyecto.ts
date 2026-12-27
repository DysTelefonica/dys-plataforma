import { z } from "zod";
import { accionSchema, MENSAJES_ACCION } from "./acciones-proyecto.js";
import { altaProyectoSchema } from "./alta-proyecto.js";
import type { Cambiada, NcGuardada } from "./edicion-proyecto.js";
import { textoEscrito } from "./texto.js";

/*
 * Las tareas de una acción correctiva de una no conformidad de proyecto. `POST /api/nc-proyecto/:id/acciones/:accion/tareas`
 * lleva los seis campos y responde 201 con `TareaCreada`; `PUT /api/nc-proyecto/:id/tareas/:tarea`, la `base`, los
 * `valores` y el `motivo`, y responde 200 con `NcGuardada`. Las dos van como JSON o, para adjuntar a la vez la evidencia,
 * como `multipart/form-data`: `datos`, ese mismo JSON; `evidencia`, el fichero, y `tituloEvidencia`, su título, que si no
 * llega es el nombre del fichero sin extensión.
 */

/** AAAA-MM-DD, de un día que existe, o "". */
const fecha = z
  .string()
  .trim()
  .pipe(z.union([z.literal(""), z.iso.date()]))
  .default("");

export const tareaSchema = z.object({
  // El Access cambia los mismos caracteres que en la descripción de una NC (ARProyectoOperaciones.cls:148-149).
  tarea: altaProyectoSchema.shape.descripcion,
  inicio: fecha,
  finPrevisto: fecha,
  finReal: fecha,
  /** El `valor` de uno de los jefes de proyecto que se ofrecen en el alta de una NC; "", el de su acción. */
  responsable: accionSchema.shape.responsable,
  notas: accionSchema.shape.notas,
});
export type ValoresTarea = z.infer<typeof tareaSchema>;
export type CampoTarea = keyof ValoresTarea;

/** `GET /api/nc-proyecto/:id/tareas/:tarea/edicion`: lo guardado, para abrirla y mandarlo después como `base`. */
export type EdicionTarea = {
  numero: number;
  accion: { id: number; numero: number };
  valores: ValoresTarea;
  /** Cuántos tiene la tarea. */
  documentos: number;
  replanificaciones: number;
  /** De ella y de lo que tiene: se manda tal cual en la `base` para borrarla. */
  huella: string;
};

/** La `base` son los valores como estaban guardados al abrirla; lo que no tiene valor, "". */
export const edicionTareaSchema = z.object({
  base: z.object({
    tarea: z.string(),
    inicio: z.string(),
    finPrevisto: z.string(),
    finReal: z.string(),
    responsable: z.string(),
    notas: z.string(),
  }),
  // Se comprueban campo a campo, como en el alta.
  valores: z.looseObject({}).catch({}),
  /** Solo cuenta, y hace falta, si cambia el fin previsto que ya tenía. */
  motivo: textoEscrito.catch(""),
});

/** Lo que se dice de cada campo que falta o no vale. */
export const MENSAJES_TAREA: Record<CampoTarea, string> = {
  tarea: "Escriba la tarea",
  inicio: "Ponga una fecha válida",
  finPrevisto: "Ponga una fecha válida",
  finReal: "Ponga una fecha válida",
  responsable: MENSAJES_ACCION.responsable,
  notas: MENSAJES_ACCION.notas,
};

/** El 400: un mensaje por cada campo que falta o no vale. `evidencia` es el documento que pide una tarea terminada. */
export type RechazoTarea = {
  error: string;
  campos: Partial<Record<CampoTarea | "evidencia" | "tituloEvidencia" | "motivo", string>>;
};
/** El 201: la tarea creada y los estados de su NC. */
export type TareaCreada = { id: number; numero: number } & NcGuardada;
/** El 409 cuando otra persona la ha cambiado, con lo que hay ahora. */
export type TareaCambiada = Cambiada<{ valores: ValoresTarea }>;
