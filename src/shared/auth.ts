import { z } from "zod";
import { perfilSchema } from "./perfil.js";

export const loginSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
});

export type Login = z.infer<typeof loginSchema>;

const aplicacionBase = z.object({
  clave: z.string(),
  nombre: z.string(),
  descripcion: z.string(),
});

export const meSchema = z.object({
  usuario: z.object({
    id: z.number().int(),
    email: z.string(),
    nombre: z.string(),
    cargo: z.string(),
  }),
  esAdmin: z.boolean(),
  /** Aplicaciones a las que tiene acceso, con su perfil. */
  aplicaciones: z.array(aplicacionBase.extend({ perfil: perfilSchema })),
  /** Aplicaciones de la plataforma a las que no tiene acceso. */
  otrasAplicaciones: z.array(aplicacionBase),
});

export type Me = z.infer<typeof meSchema>;
