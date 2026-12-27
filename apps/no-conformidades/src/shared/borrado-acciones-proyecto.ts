import { z } from "zod";
import { type EdicionAccion, edicionAccionSchema } from "./acciones-proyecto.js";
import type { Cambiada } from "./edicion-proyecto.js";
import { type EdicionTarea, edicionTareaSchema } from "./tareas-proyecto.js";

/*
 * Borrar una tarea o una acción correctiva de una no conformidad de proyecto. Las dos rutas llevan en `base` los valores y
 * la `huella` que dio su `/edicion` a quien borra, y responden 200 con `NcGuardada`; las mismas de `/api/nc-auditoria`,
 * con `AccionAuditoriaBorrada`. Si ella o algo de lo que se va con
 * ella ya no es lo que se leyó, 409 con lo que daría ahora `/edicion`: con esa `huella` se puede volver a confirmar.
 */

const huella = z.string().regex(/^\d{1,10}-[0-9a-f]{64}$/);

/** `DELETE /api/nc-proyecto/:id/tareas/:tarea`. */
export const borradoTareaSchema = z.object({
  base: edicionTareaSchema.shape.base.extend({ huella }),
});
export type BaseBorradoTarea = z.infer<typeof borradoTareaSchema>["base"];

/** `DELETE /api/nc-proyecto/:id/acciones/:accion`. */
export const borradoAccionSchema = z.object({
  base: edicionAccionSchema.shape.base.extend({ huella }),
});
export type BaseBorradoAccion = z.infer<typeof borradoAccionSchema>["base"];

/** El 409 al borrar una tarea. */
export type TareaCambiadaAlBorrar = Cambiada<EdicionTarea>;
/** El 409 al borrar una acción, con cada una de sus tareas entera: lo que ha cambiado puede ser suyo. */
export type AccionCambiadaAlBorrar = Cambiada<
  Omit<EdicionAccion, "tareas"> & { tareas: ({ id: number } & EdicionTarea)[] }
>;
