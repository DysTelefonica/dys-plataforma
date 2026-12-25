import { z } from "zod";
import { perfilSchema } from "./perfil.js";
import { suplantacionActivaSchema } from "./suplantacion.js";

export const loginSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
});

export type Login = z.infer<typeof loginSchema>;

export const meSchema = z.object({
  /** Hora del servidor (ISO): la cuenta atrás de la suplantación se calcula contra ella, no contra el reloj del navegador. */
  ahora: z.string(),
  usuario: z.object({ id: z.string(), nombre: z.string() }),
  perfil: perfilSchema,
  esAdmin: z.boolean(),
  /** Ha entrado con el pase de la Lanzadera: la sesión y la suplantación se gestionan allí. */
  porLanzadera: z.boolean(),
  /** Solo mientras una persona administradora ve la aplicación como otra: todo lo anterior es de `sujeto`. */
  suplantacion: suplantacionActivaSchema.nullable(),
});

export type Me = z.infer<typeof meSchema>;
