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
const numero = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .refine((n) => n <= 2_147_483_647);

/** Query of `GET /api/solicitudes`. Strict: an unknown parameter is rejected, never ignored. */
export const consultaSolicitudesSchema = z.strictObject({
  // PostgreSQL text cannot hold NUL: reject it here instead of failing in SQL.
  q: z
    .string()
    .max(120)
    .refine((v) => !v.includes("\0"))
    .default(""),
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
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(10),
});
export type ConsultaSolicitudes = z.infer<typeof consultaSolicitudesSchema>;

export type FilaSolicitud = {
  id: number;
  idExpediente: number;
  estado: string;
  tipo: string;
  tipoNombre: string;
  codigo: string;
  nemotecnico: string | null;
  responsableTecnico: string | null;
  responsableCalidad: string | null;
};

export type Opcion<Id = number> = { id: Id; nombre: string };

/**
 * `GET /api/solicitudes/opciones`: values of the advanced filters. The list of responsables de calidad is
 * missing: it needs `lanzadera_legacy.tbusuariosaplicacionespermisos`, which is not in the replica.
 */
export type OpcionesFiltros = {
  tipos: Opcion<string>[];
  estados: Opcion[];
  responsablesTecnicos: Opcion[];
  suministradores: Opcion[];
};

/** One page of rows; `total` counts every page. */
export type RespuestaSolicitudes = { filas: FilaSolicitud[]; total: number };
