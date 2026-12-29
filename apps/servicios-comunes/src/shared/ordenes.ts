import { z } from "zod";

/*
 * Contrato de `GET /api/ordenes`, formato `version: 1`: las órdenes que el tablero ofrece a un programa de línea de
 * órdenes común, para que no lleve una copia de ellas. Lo leerán el programa y las demás aplicaciones, que declaran
 * las suyas con este mismo formato. Los campos nuevos que no rompan lo existente no cambian `version`, y por eso los
 * esquemas ignoran los que no conocen; quitar, renombrar o cambiar el significado de uno sí.
 *
 * La respuesta solo trae lo que quien pregunta puede hacer ahora. Ocultar una orden no la prohíbe ni la permite:
 * cada petición la decide el servidor.
 */

export const VERSION_ORDENES = 1 as const;
export const RUTA_ORDENES = "/api/ordenes";

/** Las partes del tablero: el ámbito de un token, lo que la persona deja hacer al programa. */
export const PARTES = ["tareas", "vinculos", "aprobar", "catalogo", "informes"] as const;
export type Parte = (typeof PARTES)[number];

export const NIVELES = ["leer", "cambiar"] as const;
export const nivelSchema = z.enum(NIVELES);
export type Nivel = z.infer<typeof nivelSchema>;

export const METODOS = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const;

export const TIPOS_DATO = ["texto", "entero", "booleano", "lista", "objeto", "archivo"] as const;
/** Por dónde viaja un dato: en la dirección (`ruta`), tras el `?` (`consulta`), en el cuerpo JSON o como fichero. */
export const SITIOS_DATO = ["ruta", "consulta", "cuerpo", "archivo"] as const;

/** Lo que el servidor admite de un dato; todo opcional. En una lista, el largo es el número de elementos. */
export const limitesSchema = z.object({
  largoMin: z.number().int().optional(),
  /** Caracteres de un texto o elementos de una lista. */
  largoMax: z.number().int().optional(),
  minimo: z.number().optional(),
  /** En un archivo, bytes. */
  maximo: z.number().optional(),
  /** Expresión regular que ha de cumplir el texto entero. */
  patron: z.string().optional(),
  /** Los únicos valores admitidos; en un archivo, sus tipos de medios. */
  valores: z.array(z.string()).optional(),
});
export type Limites = z.infer<typeof limitesSchema>;

export const datoSchema = z.object({
  nombre: z.string().min(1),
  tipo: z.enum(TIPOS_DATO),
  requerido: z.boolean(),
  donde: z.enum(SITIOS_DATO),
  ayuda: z.string().min(1),
  limites: limitesSchema,
  /** Solo en una lista: lo que admite cada elemento. */
  elemento: limitesSchema.optional(),
});
export type Dato = z.infer<typeof datoSchema>;

export const ejemploSchema = z.object({
  /** El valor de cada `:parametro` de la ruta. */
  ruta: z.record(z.string(), z.string()),
  consulta: z.record(z.string(), z.string()),
  cuerpo: z.unknown().optional(),
  /** Si la orden sube un fichero: cómo se llama y de qué tipo es. */
  archivo: z.object({ nombre: z.string(), tipo: z.string() }).optional(),
});
export type Ejemplo = z.infer<typeof ejemploSchema>;

export const ordenSchema = z.object({
  /** Estable, en minúsculas y con las palabras unidas por `-`. */
  nombre: z.string().regex(/^[a-z]+(-[a-z]+)*$/),
  /** Una frase que explica qué hace. */
  explicacion: z.string().min(1),
  /** Cuándo conviene usarla. */
  cuando: z.string().min(1),
  /** Cada aplicación tiene las suyas. */
  parte: z.string().regex(/^[a-z]+$/),
  nivel: nivelSchema,
  /**
   * Si pide el «sí» fuerte de la persona: aprobar o rechazar con la ficha, mover una tarea sin ficha a «Aprobadas» o
   * «Rechazadas» (el movimiento libre), retirar un pantallazo.
   */
  confirmacionFuerte: z.boolean(),
  metodo: z.enum(METODOS),
  /** Con sus `:parametros`. */
  ruta: z.string().regex(/^\/api\//),
  /** Los tipos de medios que puede devolver. */
  devuelve: z.array(z.string()).min(1),
  datos: z.array(datoSchema),
  ejemplo: ejemploSchema,
  /** Nombres de las órdenes que suelen venir después. */
  siguientes: z.array(z.string()),
});
export type Orden = z.infer<typeof ordenSchema>;

export const ordenesSchema = z.object({
  version: z.literal(VERSION_ORDENES),
  ordenes: z.array(ordenSchema),
});
export type Ordenes = z.infer<typeof ordenesSchema>;
