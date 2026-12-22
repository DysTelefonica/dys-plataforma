import { z } from "zod";

/** «Actualizar para informe» (EXP-074): cuántas No Conformidades del expediente cambiaron de `JuridicaExp`. */
export const actualizarInformeSchema = z.object({ actualizadas: z.number().int().min(0) });
export type ActualizarInforme = z.infer<typeof actualizarInformeSchema>;
