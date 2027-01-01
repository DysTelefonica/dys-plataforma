import { z } from "zod";

const requisitoSchema = z.object({
  /** Stable; the text can change. */
  clave: z.string(),
  texto: z.string(),
  /** `manual`: nobody checks it, neither here nor in the Access. */
  estado: z.enum(["cumplido", "pendiente", "manual"]),
});
export type Requisito = z.infer<typeof requisitoSchema>;

/** `GET /api/solicitudes/:id/requisitos`: those of the current state, in order. Empty if the Access shows none. */
export const requisitosSolicitudSchema = z.object({ requisitos: z.array(requisitoSchema) });
export type RequisitosSolicitud = z.infer<typeof requisitosSolicitudSchema>;
