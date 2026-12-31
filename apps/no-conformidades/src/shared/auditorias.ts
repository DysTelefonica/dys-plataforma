import { z } from "zod";
import { documentoSchema } from "./ficha-proyecto.js";
import { ABIERTAS, ESTADOS, idSchema, siNo, texto } from "./nc-proyecto.js";

/** Los valores fijos del Access (Form_FormAuditoriasGestion.form.txt:879-881). */
export const TIPOS_AUDITORIA = ["Interna", "Externa"] as const;

/** `GET /api/auditorias`: lo que no se indica, no filtra. */
export const consultaAuditoriasSchema = z.strictObject({
  anio: z.coerce.number().int().min(1).max(9999).optional(),
  tipo: z.enum(TIPOS_AUDITORIA).optional(),
});
export type ConsultaAuditorias = z.infer<typeof consultaAuditoriasSchema>;

export const auditoriasSchema = z.object({
  /** Los años que tienen alguna, del más reciente al más antiguo. */
  anios: z.array(z.number().int()),
  items: z.array(
    z.object({
      id: z.number().int(),
      /** El año y el tipo: `2026_Interna`. */
      nombre: z.string(),
      tipo: z.string(),
      /** AAAA-MM-DD. */
      inicio: z.string().nullable(),
      fin: z.string().nullable(),
      noConformidades: z.number().int(),
      /** Los de la auditoría, sin contar los de sus NC ni los de sus tareas. */
      documentos: z.array(documentoSchema),
    }),
  ),
});
export type Auditorias = z.infer<typeof auditoriasSchema>;

/** Lo que guarda el Access en `tipo` y cómo se lee. */
export const TITULOS_TIPO = {
  NC: "No conformidad",
  OB: "Observación",
  OP: "Oportunidad de mejora",
} as const;
export type TipoNcAuditoria = keyof typeof TITULOS_TIPO;
export const TIPOS_NC = Object.keys(TITULOS_TIPO) as TipoNcAuditoria[];

export const COLUMNAS_NC_AUDITORIA = [
  "auditoria",
  "descripcion",
  "tipo",
  "responsable",
  "estado",
  "apertura",
  "cierre",
] as const;
export type ColumnaNcAuditoria = (typeof COLUMNAS_NC_AUDITORIA)[number];

/** `GET /api/nc-auditoria`: lo que no se indica, no filtra; un texto vacío, tampoco. */
export const consultaNcAuditoriaSchema = z.strictObject({
  /** Palabra clave: descripción, causa raíz, acciones correctivas y tareas. */
  q: texto.optional(),
  auditoria: idSchema.optional(),
  tipo: z.enum(TIPOS_NC).optional(),
  estado: z.enum([ABIERTAS, ...ESTADOS]).optional(),
  descripcion: texto.optional(),
  /** Responsable de implantación, por su identificador de la Lanzadera. */
  responsable: idSchema.optional(),
  /** «Con control de eficacia». */
  requiereControl: siNo.optional(),
  /** «Control de eficacia relleno». */
  controlDescrito: siNo.optional(),
  /** Por tipo y número (constructor.bas:1995, 6176 y 6249). */
  sort: z.enum(COLUMNAS_NC_AUDITORIA).default("tipo"),
  dir: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(200).default(50),
});
export type ConsultaNcAuditoria = z.infer<typeof consultaNcAuditoriaSchema>;

export const paginaNcAuditoriaSchema = z.object({
  total: z.number().int(),
  page: z.number().int(),
  size: z.number().int(),
  paginas: z.number().int(),
  /** Cuántas más cumplen los demás filtros en otros estados; `null` si no se filtra por estado. */
  enOtrosEstados: z.number().int().nullable(),
  items: z.array(
    z.object({
      id: z.number().int(),
      auditoria: z.string(),
      numero: z.string(),
      descripcion: z.string(),
      /** Uno de `TITULOS_TIPO`; la base admite otros y ninguno, que salen como están o vacíos. */
      tipo: z.string(),
      responsable: z.string(),
      estado: z.enum(ESTADOS),
      /** AAAA-MM-DD. */
      apertura: z.string().nullable(),
      cierre: z.string().nullable(),
    }),
  ),
});
export type PaginaNcAuditoria = z.infer<typeof paginaNcAuditoriaSchema>;

const opcionSchema = z.object({ id: z.number().int(), nombre: z.string() });

/** `GET /api/nc-auditoria/opciones`: los valores de los filtros. */
export const opcionesNcAuditoriaSchema = z.object({
  auditorias: z.array(opcionSchema),
  responsables: z.array(opcionSchema),
  /** Los filtros con los que empieza quien ha entrado. Se pueden quitar: no son un permiso. */
  inicial: z.object({ estado: z.literal(ABIERTAS), responsable: z.number().int().optional() }),
});
export type OpcionesNcAuditoria = z.infer<typeof opcionesNcAuditoriaSchema>;
