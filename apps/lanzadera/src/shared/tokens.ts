import { z } from "zod";

export const MAX_TOKENS_VIVOS = 10;
export const DIAS_CADUCIDAD = [30, 90, 365] as const;
/** Desde cuántos días antes de caducar la lista lo avisa. */
export const AVISO_DIAS = 30;
export const NOMBRE_TOKEN_MAX = 60;
export const PREFIJO_TOKEN = "dys_";

export const MENSAJE_NOMBRE_TOKEN = `Escriba un nombre de 1 a ${NOMBRE_TOKEN_MAX} caracteres, sin saltos de línea ni otros caracteres de control.`;
export const MENSAJE_CADUCIDAD = "Elija una caducidad de 30, 90 o 365 días.";
export const MENSAJE_AMBITOS = "Elija al menos un permiso de los disponibles.";
export const MENSAJE_SIN_CONTRASENA = "Escriba su contraseña.";

/** El nombre ya sin espacios sobrantes: de 1 a 60 caracteres visibles y ninguno de control. */
export const nombreTokenSchema = z
  .string(MENSAJE_NOMBRE_TOKEN)
  .trim()
  .refine((n) => [...n].length >= 1 && [...n].length <= NOMBRE_TOKEN_MAX && !/\p{Cc}/u.test(n), {
    message: MENSAJE_NOMBRE_TOKEN,
  });

/** Lo que se envía para crear un token. */
export const crearTokenSchema = z.object({
  nombre: nombreTokenSchema,
  dias: z.union(
    DIAS_CADUCIDAD.map((d) => z.literal(d)),
    MENSAJE_CADUCIDAD,
  ),
  ambitos: z.array(z.string().max(100), MENSAJE_AMBITOS).min(1, MENSAJE_AMBITOS).max(100),
  contrasena: z.string(MENSAJE_SIN_CONTRASENA).min(1, MENSAJE_SIN_CONTRASENA).max(200),
});
export type CrearToken = z.infer<typeof crearTokenSchema>;

const nivelSchema = z.enum(["leer", "cambiar"]);

/** El catálogo que ve esa persona: solo sus aplicaciones, con lo disponible y lo que todavía no. */
export const catalogoTokensSchema = z.object({
  aplicaciones: z.array(
    z.object({
      clave: z.string(),
      nombre: z.string(),
      leer: z.string(),
      cambiar: z.string(),
      disponible: z.boolean(),
      soloAdministracion: z.boolean(),
      partes: z.array(
        z.object({
          clave: z.string(),
          nombre: z.string(),
          niveles: z.array(nivelSchema),
          disponible: z.boolean(),
        }),
      ),
    }),
  ),
});
export type CatalogoTokens = z.infer<typeof catalogoTokensSchema>;

/** Un token tal como se lista: nunca lleva su valor, solo cómo empieza. */
export const tokenListadoSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  principio: z.string(),
  ambitos: z.array(z.string()),
  creadoEn: z.string(),
  caducaEn: z.string(),
  /** Días que quedan, redondeados hacia arriba. */
  diasRestantes: z.number().int(),
  ultimoUso: z.string().nullable(),
});
export type TokenListado = z.infer<typeof tokenListadoSchema>;

export const tokensSchema = z.object({ tokens: z.array(tokenListadoSchema) });

/** Los de todas las personas: con la persona a la que pertenece cada uno. */
export const tokensAjenosSchema = z.object({
  tokens: z.array(
    tokenListadoSchema.extend({ persona: z.object({ id: z.number().int(), nombre: z.string() }) }),
  ),
});
export type TokenAjeno = z.infer<typeof tokensAjenosSchema>["tokens"][number];

/** La única respuesta que lleva el valor. */
export const tokenCreadoSchema = tokenListadoSchema.extend({ valor: z.string() });
export type TokenCreado = z.infer<typeof tokenCreadoSchema>;
