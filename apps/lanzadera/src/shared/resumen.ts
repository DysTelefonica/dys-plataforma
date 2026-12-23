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
