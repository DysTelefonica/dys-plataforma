import { z } from "zod";

/** Pregunta de confirmación del legacy (`FormExpedientesGestion.Eliminar`, :2746): título «Eliminar», por defecto «No». */
export const PREGUNTA_ELIMINAR = "¿Desea realmente borrar el expediente seleccionado?";

/** Lo que devuelve `DELETE /api/expedientes/:id`: el eliminado y su padre (para reseleccionarlo en la lista). */
export const respuestaEliminarSchema = z.object({
  id: z.number().int(),
  idpadre: z.number().int().nullable(),
});
export type RespuestaEliminar = z.infer<typeof respuestaEliminarSchema>;
