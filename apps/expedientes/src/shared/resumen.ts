import { z } from "zod";

/** La ruta que lee la portada de la Lanzadera. Solo GET: la puerta, la Lanzadera y esta aplicación la reconocen igual. */
export const RUTA_RESUMEN = "/api/resumen";

/**
 * Lo único que una aplicación cuenta a la portada: dos totales y una línea que los explica. Sin personas, sin números
 * de expediente ni códigos. Cualquier otra aplicación puede copiar esta forma.
 */
export const resumenSchema = z.object({
  /** Todo lo que está pendiente, sumando las listas tal como las enseña la propia aplicación. */
  pendientes: z.number().int().min(0),
  /** De ellos, lo que la aplicación marca como urgente. */
  urgentes: z.number().int().min(0),
  /** Una frase en castellano, de usted, sin nombres ni códigos. */
  detalle: z.string(),
});
export type Resumen = z.infer<typeof resumenSchema>;
