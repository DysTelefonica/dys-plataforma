import { z } from "zod";

/** Pregunta de confirmación del legacy (`FormExpedientesGestion.Eliminar`, :2746): título «Eliminar», por defecto «No». */
export const PREGUNTA_ELIMINAR = "¿Desea realmente borrar el expediente seleccionado?";

/**
 * 409 genérico de la baja: una clave ajena de otra aplicación impidió el borrado y el recuento posterior no encontró
 * ninguna fila (la que lo usaba se borró entretanto). Hay que repetir la baja.
 */
export const USO_CONCURRENTE = "Este expediente se usa en otras aplicaciones; vuelva a intentarlo.";

/** Lo que devuelve `DELETE /api/expedientes/:id`: el eliminado y su padre (para reseleccionarlo en la lista). */
export const respuestaEliminarSchema = z.object({
  id: z.number().int(),
  idpadre: z.number().int().nullable(),
});
export type RespuestaEliminar = z.infer<typeof respuestaEliminarSchema>;
