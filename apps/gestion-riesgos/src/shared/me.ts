import { z } from "zod";

/** `GET /api/me`: authenticated user summary and menu capabilities. */
export const meSchema = z.object({
  nombre: z.string(),
  rol: z.enum(["administrador", "calidad", "tecnico"]),
  /** Whether the user can access the "Mejoras y propuestas" board. */
  tablero: z.boolean(),
  /** Present only where the data is not real (`ENTORNO_PRUEBAS=1`). */
  entornoPruebas: z.literal(true).optional(),
  /** Present only during impersonation (view or act mode). */
  suplantacion: z.object({ actor: z.string(), modo: z.enum(["ver", "actuar"]) }).optional(),
});

export type Me = z.infer<typeof meSchema>;

/** Error `codigo` returned (403) when impersonation is rejected without an audit database. */
export const SUPLANTACION = "suplantacion";
