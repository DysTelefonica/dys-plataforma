import { z } from "zod";

export const TIPOS_SOLICITUD = ["PC", "PC_SUB", "CD_CA", "CD_CA_SUB"] as const;
export type TipoSolicitud = (typeof TIPOS_SOLICITUD)[number];

export const ETIQUETAS_TIPO: Record<TipoSolicitud, string> = {
  PC: "PC · Permiso de Concesión",
  PC_SUB: "PC_SUB · Concesión Subcontratista",
  CD_CA: "CD_CA · Cambio Diseño / Clase A",
  CD_CA_SUB: "CD_CA_SUB · Cambio Subcontratista",
};

export const BANDEJAS = ["pendientes", "calidad", "desarrollo", "todas"] as const;
export type BandejaSolicitud = (typeof BANDEJAS)[number];

export const POR_PAGINA_DEFECTO = 10;
export const MAX_POR_PAGINA = 100;

const csvTipos = z
  .string()
  .optional()
  .transform((valor) => {
    if (!valor) return undefined;
    const vistos = valor
      .split(",")
      .map((t) => t.trim())
      .filter((t): t is TipoSolicitud => (TIPOS_SOLICITUD as readonly string[]).includes(t));
    return vistos.length > 0 ? [...new Set(vistos)] : undefined;
  });

export const consultaSolicitudesSchema = z.object({
  q: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => v || undefined),
  tipos: csvTipos,
  estado: z.coerce.number().int().min(1).max(9).optional().catch(undefined),
  bandeja: z.enum(BANDEJAS).default("pendientes"),
  soloAbiertas: z
    .string()
    .optional()
    .transform((v) => v === "1"),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(MAX_POR_PAGINA).default(POR_PAGINA_DEFECTO),
});
export type ConsultaSolicitudes = z.infer<typeof consultaSolicitudesSchema>;

export const filaSolicitudSchema = z.object({
  id: z.number().int(),
  codigo: z.string(),
  tipo: z.enum(TIPOS_SOLICITUD),
  idEstado: z.number().int(),
  estadoNombre: z.string(),
  idExpediente: z.number().int(),
  codExpediente: z.string().nullable(),
  nemotecnico: z.string().nullable(),
  titulo: z.string().nullable(),
  suministrador: z.string().nullable(),
  responsableTecnico: z.string().nullable(),
  responsableCalidad: z.string().nullable(),
  dias: z.number().int().min(0).nullable(),
  fechaCreacion: z.string().nullable(),
});
export type FilaSolicitud = z.infer<typeof filaSolicitudSchema>;

export const contadoresSolicitudesSchema = z.object({
  pendientesMiPerfil: z.number().int().min(0),
  enRevisionCalidadRac: z.number().int().min(0),
  enDesarrolloModificacion: z.number().int().min(0),
  peticionesSub: z.number().int().min(0),
  totalPorTipo: z.record(z.string(), z.number().int().min(0)),
});
export type ContadoresSolicitudes = z.infer<typeof contadoresSolicitudesSchema>;

export const respuestaSolicitudesSchema = z.object({
  filas: z.array(filaSolicitudSchema),
  total: z.number().int().min(0),
  pagina: z.number().int().min(1),
  porPagina: z.number().int().min(1),
  contadores: contadoresSolicitudesSchema,
});
export type RespuestaSolicitudes = z.infer<typeof respuestaSolicitudesSchema>;

export const detalleSolicitudSchema = z.object({
  id: z.number().int(),
  codigo: z.string(),
  tipo: z.enum(TIPOS_SOLICITUD),
  estado: z.object({
    id: z.number().int(),
    nombre: z.string(),
    descripcion: z.string().nullable(),
    esInicial: z.boolean(),
    esFinal: z.boolean(),
    orden: z.number().int().nullable(),
  }),
  titulo: z.string().nullable(),
  expediente: z.object({
    id: z.number().int(),
    codExpediente: z.string().nullable(),
    nemotecnico: z.string().nullable(),
    titulo: z.string().nullable(),
    pecal: z.string().nullable(),
  }),
  suministrador: z.string().nullable(),
  responsableTecnico: z.string().nullable(),
  responsableCalidad: z.string().nullable(),
  adjuntos: z.object({ total: z.number().int().min(0), etapas: z.number().int().min(0) }),
  ncAsociada: z.object({ id: z.number().int(), codigo: z.string().nullable() }).nullable(),
  diasEnEstado: z.number().int().min(0).nullable(),
  fechaCreacion: z.string().nullable(),
  fechaModificacion: z.string().nullable(),
  revisionCalidad: z.object({ estado: z.string(), comentarios: z.string().nullable() }),
  resumen: z.string(),
});
export type DetalleSolicitud = z.infer<typeof detalleSolicitudSchema>;

export const paramsIdSolicitudSchema = z.object({
  id: z.coerce.number().int().positive().max(2_147_483_647),
});

export const estadoCatalogoSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
  esInicial: z.boolean(),
  esFinal: z.boolean(),
  orden: z.number().int().nullable(),
});
export type EstadoCatalogo = z.infer<typeof estadoCatalogoSchema>;

export const respuestaEstadosSchema = z.object({
  estados: z.array(estadoCatalogoSchema),
});
export type RespuestaEstados = z.infer<typeof respuestaEstadosSchema>;

/** Serializes active filters into URLSearchParams for `/api/solicitudes` and Excel export. */
export function construirQuerySolicitudes(
  filtros: Partial<ConsultaSolicitudes>,
  incluirPaginacion = true,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filtros.q?.trim()) params.set("q", filtros.q.trim());
  if (filtros.tipos && filtros.tipos.length > 0) params.set("tipos", filtros.tipos.join(","));
  if (filtros.estado !== undefined) params.set("estado", String(filtros.estado));
  if (filtros.bandeja && filtros.bandeja !== "pendientes") params.set("bandeja", filtros.bandeja);
  if (filtros.soloAbiertas) params.set("soloAbiertas", "1");
  if (incluirPaginacion) {
    if (filtros.pagina && filtros.pagina > 1) params.set("pagina", String(filtros.pagina));
    if (filtros.porPagina && filtros.porPagina !== POR_PAGINA_DEFECTO) {
      params.set("porPagina", String(filtros.porPagina));
    }
  }
  return params;
}
