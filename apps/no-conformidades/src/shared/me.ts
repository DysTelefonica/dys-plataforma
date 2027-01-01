import { z } from "zod";

/** `GET /api/me`: la persona que ha entrado y lo que necesita el menú. */
export const meSchema = z.object({
  nombre: z.string(),
  rol: z.enum(["administrador", "calidad", "tecnico"]),
  /** Si puede usar el tablero de «Mejoras y propuestas». */
  tablero: z.boolean(),
  /** Solo donde los datos no son reales (`ENTORNO_PRUEBAS=1`). */
  entornoPruebas: z.literal(true).optional(),
  /** Solo si otra persona ve la aplicación como ella, en solo lectura, o actúa en su nombre: quién es y en qué modo. */
  suplantacion: z.object({ actor: z.string(), modo: z.enum(["ver", "actuar"]) }).optional(),
});

export type Me = z.infer<typeof meSchema>;

/** El `codigo` del rechazo (403) a quien viene como otra persona cuando no hay base donde anotarlo. */
export const SUPLANTACION = "suplantacion";
