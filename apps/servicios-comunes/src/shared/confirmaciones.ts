import { z } from "zod";
import { detalleTareaSchema } from "./tablero.js";

/*
 * Contrato de las confirmaciones de operaciones delicadas pedidas con un token personal: el servidor guarda la
 * operación sin ejecutarla y responde 202; la persona la confirma o la rechaza desde su sesión web en nombre propio.
 */

export const ORDENES_CONFIRMACION = [
  "recolocar-a-resolucion",
  "enviar-ficha",
  "retirar-pantallazo",
] as const;
export const ordenConfirmacionSchema = z.enum(ORDENES_CONFIRMACION);
export type OrdenConfirmacion = z.infer<typeof ordenConfirmacionSchema>;

export const ESTADOS_CONFIRMACION = [
  "pendiente",
  "confirmada",
  "rechazada",
  "caducada",
  "obsoleta",
] as const;
export const estadoConfirmacionSchema = z.enum(ESTADOS_CONFIRMACION);
export type EstadoConfirmacion = z.infer<typeof estadoConfirmacionSchema>;

/** Un elemento de `GET /api/confirmaciones`, para la campana de la Lanzadera. */
export const confirmacionPendienteSchema = z.object({
  id: z.number().int().positive(),
  aplicacion: z.literal("tablero"),
  tareaId: z.number().int().positive(),
  texto: z.string(),
  creadoEn: z.string(),
  caducaEn: z.string(),
});
export type ConfirmacionPendiente = z.infer<typeof confirmacionPendienteSchema>;

export const listaConfirmacionesSchema = z.object({
  confirmaciones: z.array(confirmacionPendienteSchema),
});
export type ListaConfirmaciones = z.infer<typeof listaConfirmacionesSchema>;

/** Respuesta de `GET /api/confirmaciones/:id`. */
export const detalleConfirmacionSchema = z.object({
  id: z.number().int().positive(),
  estado: estadoConfirmacionSchema,
  texto: z.string(),
  caducaEn: z.string(),
  resueltoEn: z.string().nullable(),
});
export type DetalleConfirmacion = z.infer<typeof detalleConfirmacionSchema>;

/** Respuesta `202 Accepted` cuando un token pide una operación delicada. */
export const confirmacionCreadaSchema = z.object({
  codigo: z.literal("confirmacion_pendiente"),
  error: z.string(),
  confirmacion: z.object({
    id: z.number().int().positive(),
    estado: z.literal("pendiente"),
    texto: z.string(),
    caducaEn: z.string(),
  }),
});
export type ConfirmacionCreada = z.infer<typeof confirmacionCreadaSchema>;

/** Respuesta `200` de `POST /api/confirmaciones/:id/rechazar`. */
export const confirmacionRechazadaSchema = z.object({
  id: z.number().int().positive(),
  estado: z.literal("rechazada"),
  resueltoEn: z.string(),
});
export type ConfirmacionRechazada = z.infer<typeof confirmacionRechazadaSchema>;

/** Respuesta `200` de `POST /api/confirmaciones/:id/confirmar`. */
export const confirmacionConfirmadaSchema = z.object({
  id: z.number().int().positive(),
  estado: z.literal("confirmada"),
  resueltoEn: z.string(),
  tarea: detalleTareaSchema,
});
export type ConfirmacionConfirmada = z.infer<typeof confirmacionConfirmadaSchema>;
