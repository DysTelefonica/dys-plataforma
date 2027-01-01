import { z } from "zod";
import { numero, type Opcion, paginacion } from "./solicitudes.js";

/** Texts of the Access (`PeticionSubBuscadorServicio.cls:44-45` at 26be0a2). */
const FECHA_NO_VALIDA = "Las fechas del filtro deben ser fechas válidas o quedar vacías.";
const RANGO_NO_VALIDO = "La fecha desde del filtro no puede ser posterior a la fecha hasta.";

/** `YYYY-MM-DD`, or empty for no limit. PostgreSQL has no year 0. */
const fecha = z
  .string(FECHA_NO_VALIDA)
  .refine((v) => !v || (z.iso.date().safeParse(v).success && v >= "0001"), FECHA_NO_VALIDA)
  .default("");

/** Query of `GET /api/peticiones`. Strict: an unknown parameter is rejected, never ignored. */
export const consultaPeticionesSchema = z
  .strictObject({
    subsuministrador: numero.optional(),
    expediente: numero.optional(),
    /** Both days are included. */
    fechaDesde: fecha,
    fechaHasta: fecha,
    resultado: z.enum(["APROBADA", "RECHAZADA"]).optional(),
    vinculacion: z.enum(["VINCULADA", "PENDIENTE"]).optional(),
    responsableCalidad: numero.optional(),
    ...paginacion,
  })
  .refine((c) => !c.fechaDesde || !c.fechaHasta || c.fechaDesde <= c.fechaHasta, {
    path: ["fechaDesde"],
    message: RANGO_NO_VALIDO,
  });
export type ConsultaPeticiones = z.infer<typeof consultaPeticionesSchema>;

/** Values as stored; the screen gives them their labels. */
export type FilaPeticion = {
  id: number;
  /** Null, like the nemotécnico and the responsable, if the expediente is not found. */
  codigoExpediente: string | null;
  nemotecnico: string | null;
  /** Nemotécnico or, without it, name. */
  subsuministrador: string | null;
  tipo: string;
  resultado: string;
  /** Null while it has no solicitud: the Access shows «Pendiente». */
  idSolicitud: number | null;
  responsableCalidad: string | null;
  fechaCreacion: string;
};

/** One page of rows; `total` counts every page. */
export type RespuestaPeticiones = { filas: FilaPeticion[]; total: number };

/** `GET /api/peticiones/opciones`: values of the filters, with the texts of the Access. */
export type OpcionesPeticiones = {
  subsuministradores: Opcion[];
  expedientes: Opcion[];
  responsablesCalidad: Opcion[];
};

/** `GET /api/peticiones/:id`: what the record of the Access shows. Values as stored. */
export type FichaPeticion = {
  id: number;
  idExpediente: number;
  codigoExpediente: string | null;
  nemotecnico: string | null;
  /** One route for each top company of the group, from the root to it. The Access joins them with «-->» and «; ». */
  cadenaContratacion: string[][];
  idSubsuministrador: number;
  /** Null if it is not found. */
  subsuministrador: string | null;
  tipo: string;
  resultado: string;
  /** Null if there is none or it has no name: then there is nothing to download. */
  documento: { id: number; nombre: string } | null;
  idSolicitud: number | null;
};
