import { z } from "zod";
import { comunesFicha, estado, fecha, texto } from "./ficha-proyecto.js";

/** `GET /api/nc-auditoria/:id`: la ficha entera de una NC de auditoría. */
export const fichaNcAuditoriaSchema = z.object({
  id: z.number().int(),
  /** El año y el tipo de la auditoría: `2026_Interna`. */
  auditoria: texto,
  numero: texto,
  estado,
  general: z.object({
    /** Uno de `TITULOS_TIPO`; la base admite otros y ninguno, que salen como están o vacíos. */
    tipo: texto,
    puntoNorma: texto,
    responsable: texto,
    descripcion: texto,
    causa: texto,
    apertura: fecha,
    cierrePrevisto: fecha,
    cierre: fecha,
    /** «Sí», «No» o vacío. */
    requiereAccion: texto,
    /** Solo si no requiere acción correctiva. */
    motivoNoAccion: texto,
    requiereControl: texto,
    /** Solo si no requiere control de eficacia. */
    motivoNoRequiere: texto,
  }),
  ...comunesFicha,
  /** `null` si no está borrada. */
  motivoBorrado: z.string().nullable(),
});
export type FichaNcAuditoria = z.infer<typeof fichaNcAuditoriaSchema>;
