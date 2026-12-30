import { z } from "zod";
import { juridicasSchema, MAX_POR_PAGINA, POR_PAGINA_DEFECTO } from "./buscador.js";
import { adjuntoFichaSchema, paramsFichaRegistroSchema } from "./ficha.js";
import { esIdTipoValido } from "./tipos.js";

const textoOpcionalSchema = z.preprocess((v) => {
  if (typeof v !== "string") return v;
  const recortado = v.trim();
  return recortado === "" ? undefined : recortado;
}, z.string().max(200).optional());

const booleanoQuerySchema = z.preprocess((v) => {
  if (v === undefined || v === null || v === "" || v === false || v === "false" || v === "0") {
    return false;
  }
  if (v === true || v === "true" || v === "1" || v === "si" || v === "sí") return true;
  return v;
}, z.boolean());

const tipoOpcionalSchema = z.preprocess((v) => {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v === "number") return v;
  if (typeof v === "string" && /^\d+$/.test(v.trim())) return Number(v.trim());
  return v;
}, z
  .number()
  .int()
  .refine(esIdTipoValido, { message: "El tipo de registro no existe en el catálogo." })
  .optional());

const enteroPositivoQuery = (defecto: number, maximo?: number) =>
  z.preprocess(
    (v) => {
      if (v === undefined || v === null || v === "") return defecto;
      if (typeof v === "number") return v;
      if (typeof v === "string" && /^\d+$/.test(v.trim())) return Number(v.trim());
      return v;
    },
    maximo !== undefined ? z.number().int().min(1).max(maximo) : z.number().int().min(1),
  );

/** Query parameters for `GET /api/relaciones` and `GET /api/relaciones/exportar.xlsx`. */
export const consultaRelacionesSchema = z.object({
  tipo: tipoOpcionalSchema,
  q: textoOpcionalSchema,
  tde: booleanoQuerySchema.default(false),
  tme: booleanoQuerySchema.default(false),
  tsol: booleanoQuerySchema.default(false),
  tis: booleanoQuerySchema.default(false),
  pagina: enteroPositivoQuery(1),
  porPagina: enteroPositivoQuery(POR_PAGINA_DEFECTO, MAX_POR_PAGINA),
});
export type ConsultaRelaciones = z.infer<typeof consultaRelacionesSchema>;

/** Path parameters for `GET /api/relaciones/:idTipo/:id` and `GET /api/relaciones/:idTipo/:id/exportar.xlsx`. */
export const paramsRelacionRegistroSchema = paramsFichaRegistroSchema;

export const filaRegistroRelacionadoSchema = z.object({
  id: z.number().int(),
  idTipo: z.number().int(),
  tipo: z.string(),
  tipoAlias: z.string(),
  asunto: z.string(),
  fecha: z.string().nullable(),
  juridicas: juridicasSchema,
  relacionesCount: z.number().int().min(0),
  adjuntosCount: z.number().int().min(0),
});
export type FilaRegistroRelacionado = z.infer<typeof filaRegistroRelacionadoSchema>;

/** Response payload for `GET /api/relaciones`. */
export const respuestaRelacionesSchema = z.object({
  filas: z.array(filaRegistroRelacionadoSchema),
  total: z.number().int().min(0),
  pagina: z.number().int().min(1),
  porPagina: z.number().int().min(1).max(MAX_POR_PAGINA),
});
export type RespuestaRelaciones = z.infer<typeof respuestaRelacionesSchema>;

export const registroRelacionesPrincipalSchema = z.object({
  id: z.number().int(),
  idTipo: z.number().int(),
  tipo: z.string(),
  tipoAlias: z.string(),
  asunto: z.string(),
  fecha: z.string().nullable(),
  juridicas: juridicasSchema,
});
export type RegistroRelacionesPrincipal = z.infer<typeof registroRelacionesPrincipalSchema>;

export const relacionDetalleItemSchema = z.object({
  idRelacion: z.number().int(),
  idTipo: z.number().int(),
  tipo: z.string(),
  tipoAlias: z.string(),
  idRegistro: z.number().int(),
  asunto: z.string().nullable(),
  fecha: z.string().nullable(),
  juridicas: juridicasSchema,
  direccion: z.enum(["origen", "destino"]),
});
export type RelacionDetalleItem = z.infer<typeof relacionDetalleItemSchema>;

/** Response payload for `GET /api/relaciones/:idTipo/:id`. */
export const detalleRelacionesSchema = z.object({
  registro: registroRelacionesPrincipalSchema,
  relacionados: z.array(relacionDetalleItemSchema),
  adjuntos: z.array(adjuntoFichaSchema),
  almacenDisponible: z.boolean(),
});
export type DetalleRelaciones = z.infer<typeof detalleRelacionesSchema>;

/** Serializes active filters into URLSearchParams for `/api/relaciones` and Excel export. */
export function construirQueryRelaciones(
  filtros: Partial<ConsultaRelaciones>,
  incluirPaginacion = true,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filtros.tipo !== undefined) params.set("tipo", String(filtros.tipo));
  if (filtros.q?.trim()) params.set("q", filtros.q.trim());
  if (filtros.tde) params.set("tde", "1");
  if (filtros.tme) params.set("tme", "1");
  if (filtros.tsol) params.set("tsol", "1");
  if (filtros.tis) params.set("tis", "1");

  if (incluirPaginacion) {
    if (filtros.pagina && filtros.pagina > 1) params.set("pagina", String(filtros.pagina));
    if (filtros.porPagina && filtros.porPagina !== POR_PAGINA_DEFECTO) {
      params.set("porPagina", String(filtros.porPagina));
    }
  }

  return params;
}
