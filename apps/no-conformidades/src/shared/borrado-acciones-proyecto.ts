import { z } from "zod";
import { type EdicionAccion, edicionAccionSchema } from "./acciones-proyecto.js";
import type { Cambiada } from "./edicion-proyecto.js";
import { edicionTareaSchema } from "./tareas-proyecto.js";

/*
 * Borrar una tarea o una acción correctiva de una no conformidad de proyecto. Las dos rutas llevan en `base` lo que
 * miraba quien borra, tal como lo da su `/edicion`, y responden 200 con `NcGuardada`.
 */

/** `DELETE /api/nc-proyecto/:id/tareas/:tarea`. Si ya no es la `base`, 409 con `TareaCambiada`. */
export const borradoTareaSchema = edicionTareaSchema.pick({ base: true });

/** `DELETE /api/nc-proyecto/:id/acciones/:accion`: en la `base`, además, los identificadores de sus tareas. */
export const borradoAccionSchema = z.object({
  base: edicionAccionSchema.shape.base.extend({ tareas: z.array(z.int32()) }),
});
export type BaseBorradoAccion = z.infer<typeof borradoAccionSchema>["base"];

/** El 409 si la acción o sus tareas ya no son las de la `base`, con lo que hay ahora. */
export type AccionCambiadaAlBorrar = Cambiada<Pick<EdicionAccion, "valores" | "tareas">>;
