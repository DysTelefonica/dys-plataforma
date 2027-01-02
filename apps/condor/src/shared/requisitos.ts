import { z } from "zod";

const requisitoSchema = z.object({
  /** Stable; the text can change. */
  clave: z.string(),
  texto: z.string(),
  estado: z.enum(["cumplido", "pendiente"]),
  /** Not listed on screen: it only says whether the solicitud can advance. */
  oculto: z.boolean().optional(),
});
export type Requisito = z.infer<typeof requisitoSchema>;

/** `GET /api/solicitudes/:id/requisitos`: those of the current state, in order. Empty if the Access shows none. */
export const requisitosSolicitudSchema = z.object({ requisitos: z.array(requisitoSchema) });
export type RequisitosSolicitud = z.infer<typeof requisitosSolicitudSchema>;
