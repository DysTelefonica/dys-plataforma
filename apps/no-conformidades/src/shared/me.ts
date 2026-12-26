import { z } from "zod";

/** `GET /api/me`: la persona que ha entrado y lo que necesita el menú. */
export const meSchema = z.object({
  nombre: z.string(),
  rol: z.enum(["administrador", "calidad", "tecnico"]),
  /** Si puede usar el tablero de «Mejoras y propuestas». */
  tablero: z.boolean(),
  /** Solo si otra persona está viendo la aplicación como ella, en solo lectura: el nombre de quien mira. */
  suplantacion: z.object({ actor: z.string() }).optional(),
});

export type Me = z.infer<typeof meSchema>;

/** El `codigo` del rechazo (403) a quien viene como otra persona en un modo que no se admite. */
export const SUPLANTACION = "suplantacion";
