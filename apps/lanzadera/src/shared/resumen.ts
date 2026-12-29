import { z } from "zod";

/** Máximo de destacados que una aplicación puede aportar al resumen. */
export const MAX_DESTACADOS = 3;

export const destacadoSchema = z.object({
  titulo: z.string(),
  referencia: z.string(),
  /** Texto de plazo ya formateado, p. ej. "Vence hoy 14:00". */
  plazo: z.string(),
  urgencia: z.enum(["alta", "media"]),
  /** Ruta de la aplicación a la que lleva el destacado. */
  enlace: z.string(),
});

export type Destacado = z.infer<typeof destacadoSchema>;

export const contadoresSchema = z.object({
  pendientes: z.number().int().min(0),
  urgentes: z.number().int().min(0),
  /** Qué cuenta la aplicación: "tareas", "avisos", "abiertas"… */
  etiqueta: z.string(),
  detalle: z.string(),
});

export type Contadores = z.infer<typeof contadoresSchema>;

const base = {
  clave: z.string(),
  destacados: z.array(destacadoSchema).max(MAX_DESTACADOS),
};

/**
 * Resumen de una aplicación. `fresco`: lectura reciente; `cache`: último dato conocido, con su
 * marca de tiempo; `no_disponible`: la aplicación no respondió (se puede abrir igualmente).
 */
export const resumenAppSchema = z.discriminatedUnion("estado", [
  z.object({
    ...base,
    estado: z.literal("fresco"),
    actualizadoEn: z.iso.datetime(),
    contadores: contadoresSchema,
  }),
  z.object({
    ...base,
    estado: z.literal("cache"),
    actualizadoEn: z.iso.datetime(),
    contadores: contadoresSchema,
  }),
  z.object({
    ...base,
    estado: z.literal("no_disponible"),
    ultimaLectura: z.iso.datetime().nullable(),
  }),
]);

export type ResumenApp = z.infer<typeof resumenAppSchema>;

export const resumenSchema = z.object({
  generadoEn: z.iso.datetime(),
  aplicaciones: z.array(resumenAppSchema),
});

export type Resumen = z.infer<typeof resumenSchema>;

/**
 * Lo que una aplicación con web contesta a la portada en `GET <su ruta>/api/resumen`: dos totales y una frase. Los
 * campos que no se conocen se descartan; lo demás debe cumplirse o la lectura cuenta como fallida.
 */
export const resumenRealSchema = z.object({
  pendientes: z.number().int().min(0),
  urgentes: z.number().int().min(0),
  /** Una línea para la persona: qué cuenta el número (por ejemplo, que las listas son las del departamento). */
  detalle: z.string().trim().min(1).max(300),
});

export type ResumenReal = z.infer<typeof resumenRealSchema>;

/**
 * Las aplicaciones cuyos totales son reales: la web de la Lanzadera se los pide a cada una, nunca el servidor. Se
 * amplía añadiendo una aplicación aquí; su número puede ser el mismo para todas las personas o el de cada una, y lo dice
 * su `detalle`. `ruta` es la dirección exacta, sin consulta, y `etiqueta` lo que cuenta el
 * número en su tarjeta.
 */
export const APLICACIONES_CON_RESUMEN_REAL = [
  { clave: "expedientes", ruta: "/expedientes/api/resumen", etiqueta: "tareas" },
  { clave: "nc", ruta: "/nc/api/resumen", etiqueta: "pendientes" },
] as const;

/** Lo que se espera a cada aplicación antes de dar su lectura por fallida. */
export const PLAZO_RESUMEN_REAL_MS = 3000;
