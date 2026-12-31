import { z } from "zod";

/** `GET /api/me`: the authenticated user and what the navigation shell needs. */
export const meSchema = z.object({
  nombre: z.string(),
  rol: z.enum(["administrador", "miembro"]),
  /** Whether the user can access the "Mejoras y propuestas" board. */
  tablero: z.boolean(),
  /** Present only where the data are not real (`ENTORNO_PRUEBAS=1`). */
  entornoPruebas: z.literal(true).optional(),
  /** Present only when another user is viewing or acting on behalf of this user. */
  suplantacion: z.object({ actor: z.string(), modo: z.enum(["ver", "actuar"]) }).optional(),
});

export type Me = z.infer<typeof meSchema>;

/** Rejection `codigo` (403) when impersonation is not enabled. */
export const SUPLANTACION = "suplantacion";
