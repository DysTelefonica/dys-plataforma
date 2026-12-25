import { z } from "zod";

/** `GET /api/me`: la persona que ha entrado y lo que necesita el menú. */
export const meSchema = z.object({
  nombre: z.string(),
  rol: z.enum(["administrador", "calidad", "tecnico"]),
  /** Si puede usar el tablero de «Mejoras y propuestas». */
  tablero: z.boolean(),
});

export type Me = z.infer<typeof meSchema>;

/** El `codigo` del rechazo (403) a quien está viendo o actuando como otra persona. */
export const SUPLANTACION = "suplantacion";
