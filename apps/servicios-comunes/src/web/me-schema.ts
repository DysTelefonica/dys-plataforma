import { z } from "zod";
import type { Me } from "../shared/me";

/** `GET /api/me`. El tipo `Me` es del contrato compartido; aquí solo se comprueba la respuesta. */
export const meSchema = z.object({
  id: z.string(),
  name: z.string(),
  adminGeneral: z.boolean(),
  permisosPorAplicacion: z.record(z.string(), z.record(z.string(), z.boolean())),
  // Un servidor que no lo dice se trata como si no admitiera datos reales.
  datosReales: z.boolean().default(false),
  aplicaciones: z.array(
    z.object({ clave: z.string(), nombre: z.string(), repositorio: z.string() }),
  ),
  impersonation: z.object({ actor: z.string(), mode: z.enum(["ver", "actuar"]) }).optional(),
}) satisfies z.ZodType<Me>;
