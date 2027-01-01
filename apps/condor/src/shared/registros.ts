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
export type FilaCambio = {
  id: number;
  fecha: string;
  usuario: string;
  /** Who was impersonating `usuario`; empty or null if nobody. */
  suplantadoPor: string | null;
  tabla: string;
  registro: number;
  campo: string | null;
  valorAnterior: string | null;
  valorNuevo: string | null;
  operacion: string;
};

/** Texts as stored, like those of a change. */
export type FilaError = {
  id: number;
  fecha: string;
  usuario: string | null;
  /** The Access does not fill it in for every error (`ErrorLogger.bas:51` at 26be0a2). */
  suplantadoPor: string | null;
  modulo: string;
  procedimiento: string | null;
  numeroError: number;
  /** It can contain file or server paths. */
  descripcionError: string;
  contexto: string | null;
};

/** One page of rows; `total` counts every page. */
export type Pagina<Fila> = { filas: Fila[]; total: number };
export type RespuestaCambios = Pagina<FilaCambio>;
export type RespuestaErrores = Pagina<FilaError>;

/** `GET /api/registros/cambios/opciones` and `/errores/opciones`: values in use of the filters. */
export type OpcionesCambios = { usuarios: string[]; tablas: string[] };
export type OpcionesErrores = { usuarios: string[]; modulos: string[] };
