import { z } from "zod";
import { modoSchema } from "./suplantacion.js";

/**
 * Lo que `GET /api/marco` cuenta a las demás aplicaciones del dominio: quién es la persona que ven y qué aplicaciones
 * tiene. Es un contrato entre aplicaciones que se publican por separado: un campo nuevo es siempre opcional y
 * ninguno se quita mientras alguna aplicación publicada lo use. No lleva correos, identificadores, permisos ni el
 * motivo de una suplantación.
 */
export const aplicacionMarcoSchema = z.object({
  clave: z.string(),
  nombre: z.string(),
  /** Dirección de su versión web; `null` si todavía solo está en Access. */
  url: z.string().nullable(),
  /** `web` si tiene versión web; `access` si no. */
  estado: z.enum(["web", "access"]),
});

export const marcoSchema = z.object({
  /** La persona efectiva: durante una suplantación, la persona vista. */
  persona: z.object({ nombre: z.string(), cargo: z.string() }),
  /** Primero las que tienen versión web; dentro de cada grupo, el orden del menú. */
  aplicaciones: z.array(aplicacionMarcoSchema),
  /** Solo mientras una persona administradora ve la plataforma como otra. */
  suplantacion: z
    .object({ modo: modoSchema, nombre: z.string(), finPrevisto: z.string() })
    .nullable(),
});

export type Marco = z.infer<typeof marcoSchema>;
