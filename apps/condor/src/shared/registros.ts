import { z } from "zod";
import { busqueda, numero, paginacion } from "./solicitudes.js";

/** Query of `GET /api/registros/cambios`. Strict: an unknown parameter is rejected, never ignored. */
export const consultaCambiosSchema = z.strictObject({
  usuario: busqueda,
  tabla: busqueda,
  /** Id of the changed row, in its own table. */
  registro: numero.optional(),
  ...paginacion,
});
export type ConsultaCambios = z.infer<typeof consultaCambiosSchema>;

/** Query of `GET /api/registros/errores`. Strict, like the other one. */
export const consultaErroresSchema = z.strictObject({
  usuario: busqueda,
  modulo: busqueda,
  /** Any part of the name. */
  procedimiento: busqueda,
  ...paginacion,
});
export type ConsultaErrores = z.infer<typeof consultaErroresSchema>;

/** Texts as stored, whole and without escaping: they can be long and hold line breaks or HTML. */
const filaCambioSchema = z.object({
  id: z.number(),
  fecha: z.string(),
  usuario: z.string(),
  /** Who was impersonating `usuario`; empty or null if nobody. */
  suplantadoPor: z.string().nullable(),
  tabla: z.string(),
  registro: z.number(),
  campo: z.string().nullable(),
  valorAnterior: z.string().nullable(),
  valorNuevo: z.string().nullable(),
  operacion: z.string(),
});
export type FilaCambio = z.infer<typeof filaCambioSchema>;

/** Texts as stored, like those of a change. */
const filaErrorSchema = z.object({
  id: z.number(),
  fecha: z.string(),
  usuario: z.string().nullable(),
  /** The Access does not fill it in for every error (`ErrorLogger.bas:51` at 26be0a2). */
  suplantadoPor: z.string().nullable(),
  modulo: z.string(),
  procedimiento: z.string().nullable(),
  numeroError: z.number(),
  /** It can contain file or server paths. */
  descripcionError: z.string(),
  contexto: z.string().nullable(),
});
export type FilaError = z.infer<typeof filaErrorSchema>;

/** One page of rows; `total` counts every page. */
export type Pagina<Fila> = { filas: Fila[]; total: number };
export const respuestaCambiosSchema = z.object({
  filas: z.array(filaCambioSchema),
  total: z.number(),
});
export type RespuestaCambios = z.infer<typeof respuestaCambiosSchema>;
export const respuestaErroresSchema = z.object({
  filas: z.array(filaErrorSchema),
  total: z.number(),
});
export type RespuestaErrores = z.infer<typeof respuestaErroresSchema>;

/** `GET /api/registros/cambios/opciones` and `/errores/opciones`: values in use of the filters. */
export const opcionesCambiosSchema = z.object({
  usuarios: z.array(z.string()),
  tablas: z.array(z.string()),
});
export type OpcionesCambios = z.infer<typeof opcionesCambiosSchema>;
export const opcionesErroresSchema = z.object({
  usuarios: z.array(z.string()),
  modulos: z.array(z.string()),
});
export type OpcionesErrores = z.infer<typeof opcionesErroresSchema>;
