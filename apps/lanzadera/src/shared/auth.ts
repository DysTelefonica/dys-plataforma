import { z } from "zod";
import { permisosAplicacionSchema } from "./permisos.js";
import { suplantacionActivaSchema } from "./suplantacion.js";

export const loginSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
});

export type Login = z.infer<typeof loginSchema>;

/**
 * Cuerpo del 401 al iniciar sesión con la contraseña correcta, pero caducada. Con 401, una página anterior, que no conoce
 * el código, enseña igualmente el texto.
 */
export const CONTRASENA_CADUCADA = {
  codigo: "contrasena_caducada",
  error: "Su contraseña de la Lanzadera web ha caducado. Elija una nueva para continuar.",
} as const;

/** Lo que la página de acceso necesita saber antes de que nadie entre: público y sin datos de nadie. */
export const opcionesSchema = z.object({ enlacePorCorreo: z.boolean() });
export type Opciones = z.infer<typeof opcionesSchema>;

const aplicacionBase = z.object({
  clave: z.string(),
  nombre: z.string(),
  descripcion: z.string(),
});

export const meSchema = z.object({
  /** Hora del servidor (ISO): la cuenta atrás de la suplantación se calcula contra ella, no contra el reloj del navegador. */
  ahora: z.string(),
  usuario: z.object({
    id: z.number().int(),
    email: z.string(),
    nombre: z.string(),
    cargo: z.string(),
  }),
  esAdmin: z.boolean(),
  /** ¿Puede esta persona gestionar tokens personales? Falso sin `TOKENS_PERSONAS` y mientras se ve o se actúa como otra. */
  tokens: z.boolean(),
  /** Entorno de pruebas: la web lo avisa siempre, porque sus datos no son reales. */
  entornoPruebas: z.boolean(),
  /** Aplicaciones a las que tiene acceso, con sus siete permisos del legacy. */
  aplicaciones: z.array(
    aplicacionBase.extend({
      permisos: permisosAplicacionSchema,
      /** Dirección de su versión web; `null` si todavía solo está en Access. */
      url: z.string().nullable(),
    }),
  ),
  /** Aplicaciones de la plataforma a las que no tiene acceso. */
  otrasAplicaciones: z.array(aplicacionBase),
  /** Solo mientras una persona administradora ve la Lanzadera como otra: todo lo anterior es de `sujeto`. */
  suplantacion: suplantacionActivaSchema.nullable(),
});

export type Me = z.infer<typeof meSchema>;
