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

/** One page of rows; `total` counts every page. */
export type RespuestaCambios = { filas: FilaCambio[]; total: number };

/** `GET /api/registros/cambios/opciones`: values in use of the filters. */
export type OpcionesCambios = { usuarios: string[]; tablas: string[] };
