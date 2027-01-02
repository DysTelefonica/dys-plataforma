import { z } from "zod";

/** `GET /api/me`: the authenticated user and what the navigation shell needs. */
export const meSchema = z.object({
  nombre: z.string(),
  rol: z.enum(["administrador", "calidad", "economia", "secretaria", "tecnico"]),
  /** Whether the user can access the "Mejoras y propuestas" board. */
  tablero: z.boolean(),
  /** Present only where the data is not real (`ENTORNO_PRUEBAS=1`). */
  entornoPruebas: z.literal(true).optional(),
});

export type Me = z.infer<typeof meSchema>;

/** Rejection `codigo` (403) when impersonation is not enabled. */
export const SUPLANTACION = "suplantacion";
