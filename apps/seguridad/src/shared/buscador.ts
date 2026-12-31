import { z } from "zod";
import { esIdTipoValido, obtenerCampoDeTipo, obtenerTipo } from "./tipos.js";

export const ORDEN_REGISTROS = ["tipo_asc", "fecha_desc", "fecha_asc", "asunto_asc"] as const;
export type OrdenRegistros = (typeof ORDEN_REGISTROS)[number];

export const POR_PAGINA_DEFECTO = 25;
export const MAX_POR_PAGINA = 100;

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Checks that a YYYY-MM-DD string represents an actual calendar date. */
export function esFechaIsoValida(valor: string): boolean {
  if (!FECHA_ISO.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

const fechaOpcionalSchema = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z
    .string()
    .refine(esFechaIsoValida, { message: "Debe tener el formato AAAA-MM-DD válido." })
    .optional(),
);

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

/** Extracts `campos` from a flat query record (supports JSON `campos` or bracket keys `campos[col]`). */
function extraerCampos(crudo: unknown): Record<string, string> | unknown {
  if (!crudo || typeof crudo !== "object") return crudo;
  const entrada = crudo as Record<string, unknown>;
  const resultado: Record<string, string> = {};

  const directo = entrada.campos;
  if (typeof directo === "string" && directo.trim() !== "") {
    try {
      const parsed = JSON.parse(directo);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "__invalido__";
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v !== "string") return "__invalido__";
        const limpio = v.trim();
        if (limpio !== "") resultado[k] = limpio;
      }
    } catch {
      return "__invalido__";
    }
  } else if (directo !== undefined && directo !== "") {
    if (typeof directo !== "object" || directo === null || Array.isArray(directo)) {
      return "__invalido__";
    }
    for (const [k, v] of Object.entries(directo as Record<string, unknown>)) {
      if (typeof v !== "string") return "__invalido__";
      const limpio = v.trim();
      if (limpio !== "") resultado[k] = limpio;
    }
  }

  for (const [k, v] of Object.entries(entrada)) {
    const match = /^campos\[([^\]]+)\]$/.exec(k);
    if (!match?.[1]) continue;
    if (typeof v !== "string") return "__invalido__";
    const limpio = v.trim();
    if (limpio !== "") resultado[match[1]] = limpio;
  }

  return resultado;
}

const camposSchema = z.record(z.string().min(1).max(120), z.string().min(1).max(200));

const baseConsultaRegistrosSchema = z
  .object({
    tipo: tipoOpcionalSchema,
    q: textoOpcionalSchema,
    asunto: textoOpcionalSchema,
    notas: textoOpcionalSchema,
    desde: fechaOpcionalSchema,
    hasta: fechaOpcionalSchema,
    tde: booleanoQuerySchema.default(false),
    tme: booleanoQuerySchema.default(false),
    tsol: booleanoQuerySchema.default(false),
    tis: booleanoQuerySchema.default(false),
    campos: camposSchema.default({}),
    pagina: enteroPositivoQuery(1),
    porPagina: enteroPositivoQuery(POR_PAGINA_DEFECTO, MAX_POR_PAGINA),
    orden: z.enum(ORDEN_REGISTROS).default("tipo_asc"),
  })
  .superRefine((datos, ctx) => {
    if (datos.desde && datos.hasta && datos.desde > datos.hasta) {
      ctx.addIssue({
        code: "custom",
        path: ["desde"],
        message: "La fecha inicial no puede ser posterior a la fecha final.",
      });
    }

    const clavesCampos = Object.keys(datos.campos);
    if (clavesCampos.length === 0) return;

    if (datos.tipo === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["campos"],
        message: "Los filtros específicos requieren seleccionar un tipo de registro.",
      });
      return;
    }

    const tipo = obtenerTipo(datos.tipo);
    if (!tipo) return;

    const rangosFecha = new Map<string, { desde?: string; hasta?: string }>();
    for (const [clave, valor] of Object.entries(datos.campos)) {
      const esDesde = clave.endsWith("__desde");
      const esHasta = clave.endsWith("__hasta");
      const columna = esDesde || esHasta ? clave.slice(0, -7) : clave;
      const campo = obtenerCampoDeTipo(tipo, columna);

      if (!campo) {
        ctx.addIssue({
          code: "custom",
          path: ["campos", clave],
          message: "El campo solicitado no pertenece al tipo seleccionado.",
        });
        continue;
      }

      if ((esDesde || esHasta) && campo.tipo !== "fecha") {
        ctx.addIssue({
          code: "custom",
          path: ["campos", clave],
          message: "Solo los campos de fecha admiten intervalo desde/hasta.",
        });
        continue;
      }

      if (campo.tipo === "fecha") {
        if (!esFechaIsoValida(valor)) {
          ctx.addIssue({
            code: "custom",
            path: ["campos", clave],
            message: "La fecha del campo específico debe tener el formato AAAA-MM-DD válido.",
          });
          continue;
        }
        const rango = rangosFecha.get(columna) ?? {};
        if (esDesde) rango.desde = valor;
        if (esHasta) rango.hasta = valor;
        rangosFecha.set(columna, rango);
      }
    }

    for (const [columna, rango] of rangosFecha) {
      if (rango.desde && rango.hasta && rango.desde > rango.hasta) {
        ctx.addIssue({
          code: "custom",
          path: ["campos", `${columna}__desde`],
          message: "La fecha inicial del campo no puede ser posterior a la fecha final.",
        });
      }
    }
  });

/** Schema for `GET /api/registros` and `GET /api/registros/exportar.xlsx` query parameters. */
export const consultaRegistrosSchema = z.preprocess((entrada) => {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) return entrada;
  const copia = { ...(entrada as Record<string, unknown>) };
  copia.campos = extraerCampos(entrada);
  return copia;
}, baseConsultaRegistrosSchema);

export type ConsultaRegistros = z.infer<typeof consultaRegistrosSchema>;

/** True when at least one search filter or record type is active. */
export function tieneCriteriosActivos(c: ConsultaRegistros): boolean {
  return (
    c.tipo !== undefined ||
    c.q !== undefined ||
    c.asunto !== undefined ||
    c.notas !== undefined ||
    c.desde !== undefined ||
    c.hasta !== undefined ||
    c.tde ||
    c.tme ||
    c.tsol ||
    c.tis ||
    Object.keys(c.campos).length > 0
  );
}

/** Query of `GET /api/tipos/exportar.xlsx`: the types to export, separated by commas; all without it. */
export const consultaExportarTiposSchema = z.object({
  ids: z
    .string()
    .regex(/^\d+(,\d+)*$/)
    .transform((v) => v.split(",").map(Number))
    .refine((ids) => ids.every(esIdTipoValido))
    .optional(),
});

/** Path parameters for `GET /api/tipos/:id/opciones`. */
export const paramsTipoSchema = z.object({
  id: z
    .string()
    .regex(/^\d+$/, "Identificador de tipo no válido.")
    .transform(Number)
    .refine(esIdTipoValido, { message: "El tipo de registro no existe en el catálogo." }),
});

/** Path parameters for `GET /api/registros/:idTipo/:id/resumen`. */
export const paramsResumenRegistroSchema = z.object({
  idTipo: z
    .string()
    .regex(/^\d+$/, "Identificador de tipo no válido.")
    .transform(Number)
    .refine(esIdTipoValido, { message: "El tipo de registro no existe en el catálogo." }),
  id: z
    .string()
    .regex(/^[1-9]\d*$/, "Identificador de registro no válido.")
    .transform(Number)
    .refine((n) => Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647, {
      message: "Identificador de registro fuera de rango.",
    }),
});

export const campoCatalogoSchema = z.object({
  columna: z.string(),
  etiqueta: z.string(),
  tipo: z.enum(["texto", "lista", "fecha"]),
  opcionesEstaticas: z.array(z.string()).optional(),
});

export const tipoCatalogoSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  alias: z.string(),
  descripcion: z.string(),
  subtipo: z.string().nullable(),
  campos: z.array(campoCatalogoSchema),
});
export type TipoCatalogo = z.infer<typeof tipoCatalogoSchema>;

export const respuestaTiposSchema = z.object({
  tipos: z.array(tipoCatalogoSchema),
});
export type RespuestaTipos = z.infer<typeof respuestaTiposSchema>;

export const respuestaOpcionesTipoSchema = z.object({
  idTipo: z.number().int(),
  opciones: z.record(z.string(), z.array(z.string())),
});
export type RespuestaOpcionesTipo = z.infer<typeof respuestaOpcionesTipoSchema>;

export const juridicasSchema = z.object({
  tde: z.boolean(),
  tme: z.boolean(),
  tsol: z.boolean(),
  tis: z.boolean(),
});
export type Juridicas = z.infer<typeof juridicasSchema>;

export const filaRegistroSchema = z.object({
  id: z.number().int(),
  idTipo: z.number().int(),
  tipo: z.string(),
  tipoAlias: z.string(),
  asunto: z.string(),
  fecha: z.string().nullable(),
  subtipo: z.string().nullable(),
  juridicas: juridicasSchema,
  adjuntos: z.number().int().min(0),
  relaciones: z.number().int().min(0),
});
export type FilaRegistro = z.infer<typeof filaRegistroSchema>;

export const respuestaRegistrosSchema = z.object({
  filas: z.array(filaRegistroSchema),
  total: z.number().int().min(0),
  pagina: z.number().int().min(1),
  porPagina: z.number().int().min(1).max(MAX_POR_PAGINA),
  requiereFiltro: z.boolean(),
});
export type RespuestaRegistros = z.infer<typeof respuestaRegistrosSchema>;

export const campoValorResumenSchema = z.object({
  columna: z.string(),
  etiqueta: z.string(),
  tipo: z.enum(["texto", "lista", "fecha"]),
  valor: z.string().nullable(),
});
export type CampoValorResumen = z.infer<typeof campoValorResumenSchema>;

export const adjuntoResumenSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  fecha: z.string().nullable(),
  encriptado: z.boolean(),
});
export type AdjuntoResumen = z.infer<typeof adjuntoResumenSchema>;

export const relacionResumenSchema = z.object({
  idRelacion: z.number().int(),
  idTipo: z.number().int(),
  tipo: z.string(),
  tipoAlias: z.string(),
  idRegistro: z.number().int(),
  asunto: z.string().nullable(),
  fecha: z.string().nullable(),
  direccion: z.enum(["origen", "destino"]),
});
export type RelacionResumen = z.infer<typeof relacionResumenSchema>;

export const resumenRegistroSchema = z.object({
  id: z.number().int(),
  idTipo: z.number().int(),
  tipo: z.string(),
  tipoAlias: z.string(),
  asunto: z.string(),
  fecha: z.string().nullable(),
  fechaRegistro: z.string().nullable(),
  usuarioRegistra: z.string().nullable(),
  notas: z.string().nullable(),
  subtipo: z.string().nullable(),
  juridicas: juridicasSchema,
  campos: z.array(campoValorResumenSchema),
  adjuntos: z.array(adjuntoResumenSchema),
  relaciones: z.array(relacionResumenSchema),
  almacenDisponible: z.boolean().default(false),
});
export type ResumenRegistro = z.infer<typeof resumenRegistroSchema>;

/** Serializes active search filters into URLSearchParams for `/api/registros` and Excel export. */
export function construirQueryRegistros(
  filtros: Partial<ConsultaRegistros>,
  incluirPaginacion = true,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filtros.tipo !== undefined) params.set("tipo", String(filtros.tipo));
  if (filtros.q?.trim()) params.set("q", filtros.q.trim());
  if (filtros.asunto?.trim()) params.set("asunto", filtros.asunto.trim());
  if (filtros.notas?.trim()) params.set("notas", filtros.notas.trim());
  if (filtros.desde) params.set("desde", filtros.desde);
  if (filtros.hasta) params.set("hasta", filtros.hasta);
  if (filtros.tde) params.set("tde", "1");
  if (filtros.tme) params.set("tme", "1");
  if (filtros.tsol) params.set("tsol", "1");
  if (filtros.tis) params.set("tis", "1");
  if (filtros.orden && filtros.orden !== "tipo_asc") params.set("orden", filtros.orden);

  if (filtros.campos) {
    const limpios: Record<string, string> = {};
    for (const [k, v] of Object.entries(filtros.campos)) {
      const recortado = v.trim();
      if (recortado !== "") limpios[k] = recortado;
    }
    if (Object.keys(limpios).length > 0) {
      params.set("campos", JSON.stringify(limpios));
    }
  }

  if (incluirPaginacion) {
    if (filtros.pagina && filtros.pagina > 1) params.set("pagina", String(filtros.pagina));
    if (filtros.porPagina && filtros.porPagina !== POR_PAGINA_DEFECTO) {
      params.set("porPagina", String(filtros.porPagina));
    }
  }

  return params;
}
