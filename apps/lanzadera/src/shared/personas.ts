import { z } from "zod";

export const CORREO_MAX = 254;
export const NOMBRE_MAX = 200;
export const CONTRASENA_MIN = 12;
export const CONTRASENA_MAX = 200;

export const MENSAJE_CORREO = `El correo no es válido (máximo ${CORREO_MAX} caracteres).`;
export const MENSAJE_NOMBRE = `El nombre es obligatorio y admite hasta ${NOMBRE_MAX} caracteres visibles.`;
export const MENSAJE_CONTRASENA = `La contraseña debe tener entre ${CONTRASENA_MIN} y ${CONTRASENA_MAX} caracteres y no puede ser solo espacios.`;
export const MENSAJE_ENLACE =
  "El enlace no es válido o ha caducado. Solicite uno nuevo a su administrador.";

export const altaPersonaSchema = z.object({
  correo: z.string().trim().toLowerCase().max(CORREO_MAX).pipe(z.email()),
  nombre: z
    .string()
    .trim()
    .min(1)
    .max(NOMBRE_MAX)
    .regex(/^\P{C}*$/u),
});
export type AltaPersona = z.infer<typeof altaPersonaSchema>;

export const personaRegistradaSchema = z.object({
  id: z.number().int(),
  correo: z.string(),
  nombre: z.string(),
});
export type PersonaRegistrada = z.infer<typeof personaRegistradaSchema>;

export const enlaceAccesoSchema = z.object({ token: z.string(), expiraEn: z.string() });
export type EnlaceAcceso = z.infer<typeof enlaceAccesoSchema>;

export const contrasenaValida = (valor: unknown): valor is string =>
  typeof valor === "string" &&
  valor.length >= CONTRASENA_MIN &&
  valor.length <= CONTRASENA_MAX &&
  valor.trim().length > 0;
