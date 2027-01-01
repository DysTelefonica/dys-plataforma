import { z } from "zod";
import { type EstadoNc, TITULOS_ESTADO } from "./estado.js";

/** El filtro «Abiertas» del Access: sin borrar y con alguna tarea sin terminar. No es uno de los diez estados. */
export const ABIERTAS = "Abiertas";
export const ESTADOS = Object.keys(TITULOS_ESTADO) as EstadoNc[];

/** Las seis columnas de la lista. */
export const COLUMNAS_NC = [
  "codigo",
  "descripcion",
  "expediente",
  "estado",
  "apertura",
  "cierre",
] as const;
export type ColumnaNc = (typeof COLUMNAS_NC)[number];

/** Lo que cabe en un `integer` de PostgreSQL. */
export const idSchema = z.coerce.number().int().positive().max(2_147_483_647);
export const texto = z.string().trim().max(200);
export const siNo = z.enum(["si", "no"]);

/** `GET /api/nc-proyecto`: lo que no se indica, no filtra; un texto vacío, tampoco. */
export const consultaNcSchema = z.strictObject({
  /** Palabra clave: descripción, causa raíz, acciones correctivas y tareas. */
  q: texto.optional(),
  codigo: z.string().max(255).optional(),
  expediente: idSchema.optional(),
  juridica: z.string().max(255).optional(),
  tipo: idSchema.optional(),
  estado: z.enum([ABIERTAS, ...ESTADOS]).optional(),
  descripcion: texto.optional(),
  notas: texto.optional(),
  /** «Con control de eficacia». */
  requiereControl: siNo.optional(),
  /** «Control de eficacia relleno». */
  controlDescrito: siNo.optional(),
  /** «Reg. cerrados»: con fecha de cierre. */
  cerrada: siNo.optional(),
  /** Responsable de Calidad y jefe de proyecto, por su identificador de la Lanzadera. */
  calidad: idSchema.optional(),
  jefe: idSchema.optional(),
  sort: z.enum(COLUMNAS_NC).default("apertura"),
  dir: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(200).default(50),
});
export type ConsultaNc = z.infer<typeof consultaNcSchema>;

/** `GET /api/nc-proyecto/exportar.xlsx`: lo mismo, sin páginas. */
export const consultaExcelSchema = consultaNcSchema.omit({ page: true, size: true });
export type ConsultaExcel = z.infer<typeof consultaExcelSchema>;

const filaNcSchema = z.object({
  id: z.number().int(),
  codigo: z.string(),
  descripcion: z.string(),
  expediente: z.string(),
  /** Este y `cierre`, en una vinculada sin borrar, son los de la original. */
  estado: z.enum(ESTADOS),
  /** AAAA-MM-DD. */
  apertura: z.string().nullable(),
  cierre: z.string().nullable(),
  /** El código de la NC original, si esta es una vinculada. */
  vinculadaCon: z.string().nullable(),
});

export const paginaNcSchema = z.object({
  total: z.number().int(),
  page: z.number().int(),
  size: z.number().int(),
  paginas: z.number().int(),
  /** Cuántas más cumplen los demás filtros en otros estados; `null` si no se filtra por estado. */
  enOtrosEstados: z.number().int().nullable(),
  items: z.array(filaNcSchema),
});
export type PaginaNc = z.infer<typeof paginaNcSchema>;

const opcionSchema = z.object({ id: z.number().int(), nombre: z.string() });

/** `GET /api/nc-proyecto/opciones`: los valores de los filtros. Los estados son los de `TITULOS_ESTADO`. */
export const opcionesNcSchema = z.object({
  codigos: z.array(z.string()),
  /** Se buscan por identificador, nombre o título. */
  expedientes: z.array(opcionSchema.extend({ titulo: z.string() })),
  juridicas: z.array(z.string()),
  tipos: z.array(opcionSchema),
  calidad: z.array(opcionSchema),
  jefes: z.array(opcionSchema),
  /** Los filtros con los que empieza quien ha entrado. Se pueden quitar: no son un permiso. */
  inicial: z.object({ estado: z.literal(ABIERTAS), jefe: z.number().int().optional() }),
});
export type OpcionesNc = z.infer<typeof opcionesNcSchema>;
