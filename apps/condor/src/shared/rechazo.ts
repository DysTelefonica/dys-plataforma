import { z } from "zod";

/** Texts as stored, without escaping. Null where the Access writes «(Vacío)». */
const campoCambiadoSchema = z.object({
  /** Label of the Access or, if it has none, the stored name. */
  campo: z.string(),
  antes: z.string().nullable(),
  despues: z.string().nullable(),
  /** Last person who changed this field, and when. */
  modificadoPor: z.string().nullable(),
  fecha: z.string().nullable(),
});
export type CampoCambiado = z.infer<typeof campoCambiadoSchema>;

/** `GET /api/solicitudes/:id/cambios-rechazo`: what the técnico changed after the last rejection by Calidad. Those of the previous ones are in the history. */
export const cambiosRechazoSchema = z.object({
  /** Person and date of the latest of the changes below. The Access gives the first one (D-CON-47). */
  modificadoPor: z.string().nullable(),
  fecha: z.string().nullable(),
  /** Always the two of the Access, in its order, even without changes. */
  bloques: z.array(z.object({ nombre: z.string(), campos: z.array(campoCambiadoSchema) })),
  /** There is a stored record, but it cannot be read. */
  ilegible: z.boolean(),
});
export type CambiosRechazo = z.infer<typeof cambiosRechazoSchema>;
