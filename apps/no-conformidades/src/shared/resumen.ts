import { z } from "zod";

/** La ruta que lee la portada de la Lanzadera, con la forma del contrato de entrada. */
export const RUTA_RESUMEN = "/api/resumen";

/** Lo único que se cuenta a la portada: dos totales y qué son. Sin personas ni códigos. */
export const resumenSchema = z.object({
  /** Lo que «Inicio» enseña como pendiente a esa persona: tareas por replanificar y no conformidades por revisar. */
  pendientes: z.number().int().min(0),
  /** De ellos, las tareas por replanificar. */
  urgentes: z.number().int().min(0),
  detalle: z.string().min(1).max(300),
});
export type Resumen = z.infer<typeof resumenSchema>;
