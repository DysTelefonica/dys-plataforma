import { z } from "zod";
import { numero, paginacion } from "./solicitudes.js";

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
const filaPeticionSchema = z.object({
  id: z.number(),
  /** Null, like the nemotécnico and the responsable, if the expediente is not found. */
  codigoExpediente: z.string().nullable(),
  nemotecnico: z.string().nullable(),
  /** Nemotécnico or, without it, name. */
  subsuministrador: z.string().nullable(),
  tipo: z.string(),
  resultado: z.string(),
  /** Null while it has no solicitud: the Access shows «Pendiente». */
  idSolicitud: z.number().nullable(),
  responsableCalidad: z.string().nullable(),
  fechaCreacion: z.string(),
});
export type FilaPeticion = z.infer<typeof filaPeticionSchema>;

/** Texts of `PeticionSubBuscadorServicio.cls:80-81` at 26be0a2. */
export const RESULTADOS = [
  { id: "APROBADA", nombre: "Aprobada" },
  { id: "RECHAZADA", nombre: "Rechazada" },
];
/** `EtiquetaResultado` (`PeticionSubFormHelper.bas:177` at 26be0a2): any other value is shown as stored. */
export const nombreResultado = (guardado: string): string =>
  RESULTADOS.find(({ id }) => id === guardado.trim().toUpperCase())?.nombre ?? guardado;

/** One page of rows; `total` counts every page. */
export const respuestaPeticionesSchema = z.object({
  filas: z.array(filaPeticionSchema),
  total: z.number(),
});
export type RespuestaPeticiones = z.infer<typeof respuestaPeticionesSchema>;

const opcionesSchema = z.array(z.object({ id: z.number(), nombre: z.string() }));

/** `GET /api/peticiones/opciones`: values of the filters, with the texts of the Access. */
export const opcionesPeticionesSchema = z.object({
  subsuministradores: opcionesSchema,
  expedientes: opcionesSchema,
  responsablesCalidad: opcionesSchema,
});
export type OpcionesPeticiones = z.infer<typeof opcionesPeticionesSchema>;

/** `GET /api/peticiones/:id`: what the record of the Access shows. Values as stored. */
export const fichaPeticionSchema = z.object({
  id: z.number(),
  idExpediente: z.number(),
  codigoExpediente: z.string().nullable(),
  nemotecnico: z.string().nullable(),
  /** One route for each top company of the group, from the root to it. The Access joins them with «-->» and «; ». */
  cadenaContratacion: z.array(z.array(z.string())),
  idSubsuministrador: z.number(),
  /** Null if it is not found. */
  subsuministrador: z.string().nullable(),
  tipo: z.string(),
  resultado: z.string(),
  /** Null if there is none or it has no name: then there is nothing to download. */
  documento: z.object({ id: z.number(), nombre: z.string() }).nullable(),
  idSolicitud: z.number().nullable(),
});
export type FichaPeticion = z.infer<typeof fichaPeticionSchema>;
