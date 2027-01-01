import { z } from "zod";

/** Request types and their names. The Access shows them with a prefix and shorter `_SUB` names. */
export const NOMBRE_TIPO: Record<string, string> = {
  PC: "Propuesta de Cambio",
  PC_SUB: "Propuesta de Cambio de subcontratista",
  CD_CA: "Concesión/Desviación",
  CD_CA_SUB: "Concesión/Desviación de subcontratista",
};

const casilla = z
  .enum(["true", "false"])
  .default("false")
  .transform((v) => v === "true");

/** Positive `integer` id of the legacy tables, digits only. */
export const numero = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .refine((n) => n <= 2_147_483_647);

/** Free text of a listing. PostgreSQL text cannot hold NUL: reject it here instead of failing in SQL. */
export const busqueda = z
  .string()
  .max(120)
  .refine((v) => !v.includes("\0"))
  .default("");

export const paginacion = {
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(10),
};

/** Query of `GET /api/solicitudes`. Strict: an unknown parameter is rejected, never ignored. */
export const consultaSolicitudesSchema = z.strictObject({
  q: busqueda,
  soloPendientes: casilla,
  soloMias: casilla,
  tipo: z.enum(Object.keys(NOMBRE_TIPO)).optional(),
  /** One or more of the nine states: `3` or `3,8`. */
  estado: z
    .string()
    .transform((v) => v.split(","))
    .pipe(z.array(numero).max(9))
    .optional(),
  responsableTecnico: numero.optional(),
  responsableCalidad: numero.optional(),
  suministrador: numero.optional(),
  ...paginacion,
});
export type ConsultaSolicitudes = z.infer<typeof consultaSolicitudesSchema>;

const filaSolicitudSchema = z.object({
  id: z.number(),
  idExpediente: z.number(),
  estado: z.string(),
  tipo: z.string(),
  tipoNombre: z.string(),
  codigo: z.string(),
  nemotecnico: z.string().nullable(),
  responsableTecnico: z.string().nullable(),
  responsableCalidad: z.string().nullable(),
});
export type FilaSolicitud = z.infer<typeof filaSolicitudSchema>;

export type Opcion<Id = number> = { id: Id; nombre: string };
const opcionesSchema = z.array(z.object({ id: z.number(), nombre: z.string() }));

/** `GET /api/solicitudes/opciones`: values of the advanced filters. */
export const opcionesFiltrosSchema = z.object({
  tipos: z.array(z.object({ id: z.string(), nombre: z.string() })),
  estados: opcionesSchema,
  responsablesTecnicos: opcionesSchema,
  responsablesCalidad: opcionesSchema,
  suministradores: opcionesSchema,
});
export type OpcionesFiltros = z.infer<typeof opcionesFiltrosSchema>;

/** One page of rows; `total` counts every page. */
export const respuestaSolicitudesSchema = z.object({
  filas: z.array(filaSolicitudSchema),
  total: z.number(),
});
export type RespuestaSolicitudes = z.infer<typeof respuestaSolicitudesSchema>;
