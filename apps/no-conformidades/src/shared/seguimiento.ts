import { z } from "zod";
import { ESTADOS_TAREA } from "./ficha-proyecto.js";
import { ESTADOS, idSchema } from "./nc-proyecto.js";

export const AMBITOS = ["proyecto", "auditoria"] as const;
export type Ambito = (typeof AMBITOS)[number];

/** Con lo que empieza Seguimiento y lo que suma el contador del menú (modSeguimientoPendientes.bas). */
export const PENDIENTES = "PENDIENTES";

/** Las cinco listas de «Rev. Estados». No son el estado de la NC: una puede estar en varias. */
export const REVISIONES = [
  "REGISTRADA",
  "ACSSINTAREAS",
  "CERRADAPTECE",
  "CERRADAPTECECADUCADA",
  "CERRADACENOCONFORME",
] as const;
export type Revision = (typeof REVISIONES)[number];

const filtros = {
  /** En tareas de proyecto, el de la tarea; en lo demás, el de la NC. */
  responsable: idSchema.optional(),
  /** Solo en proyecto. */
  calidad: idSchema.optional(),
  expediente: idSchema.optional(),
  /** Solo en auditoría. */
  auditoria: idSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(200).default(50),
};

/** `GET /api/seguimiento/<ámbito>/tareas`: sin `estado`, todas, también las terminadas y las de NC borradas. */
export const consultaTareasSchema = z.strictObject({
  estado: z.enum([PENDIENTES, "ACTIVA", "PTEREPLANIFICAR", "IRREGULAR"]).optional(),
  ...filtros,
});
export type ConsultaTareas = z.infer<typeof consultaTareasSchema>;

/** `GET /api/seguimiento/proyecto/tareas/exportar.xlsx`: lo mismo, sin páginas. Las de auditoría no se exportan. */
export const consultaExcelTareasSchema = consultaTareasSchema.omit({ page: true, size: true });
export type ConsultaExcelTareas = z.infer<typeof consultaExcelTareasSchema>;

/** `GET /api/seguimiento/<ámbito>/revision`: sin `estado`, todas las que no están borradas. */
export const consultaRevisionSchema = z.strictObject({
  estado: z.enum([PENDIENTES, ...REVISIONES]).optional(),
  ...filtros,
});
export type ConsultaRevision = z.infer<typeof consultaRevisionSchema>;

const pagina = <T extends z.ZodType>(fila: T) =>
  z.object({
    total: z.number().int(),
    page: z.number().int(),
    size: z.number().int(),
    paginas: z.number().int(),
    items: z.array(fila),
  });

const deLaNc = {
  id: z.number().int(),
  /** La NC, y cómo se la nombra: su código o, en auditoría, la auditoría y el número. */
  ncId: z.number().int(),
  nc: z.string(),
  /** Vacío en auditoría. */
  expediente: z.string(),
  responsable: z.string(),
  /** Vacío en auditoría. */
  calidad: z.string(),
};

export const paginaTareasSchema = pagina(
  z.object({
    ...deLaNc,
    numeroAccion: z.number().int().nullable(),
    numero: z.number().int().nullable(),
    texto: z.string(),
    /** La tipología o, en auditoría, uno de `TITULOS_TIPO`; la base admite otros. */
    tipo: z.string(),
    estado: z.enum(ESTADOS_TAREA),
    /** Lo que el Access enseña como estado de la tarea (constructor.bas:3631-3740). */
    estadoNc: z.enum(ESTADOS),
    /** AAAA-MM-DD. */
    prevista: z.string().nullable(),
  }),
);
export type PaginaTareas = z.infer<typeof paginaTareasSchema>;

export const paginaRevisionSchema = pagina(
  z.object({ ...deLaNc, descripcion: z.string(), estado: z.enum(ESTADOS) }),
);
export type PaginaRevision = z.infer<typeof paginaRevisionSchema>;

/** `GET /api/seguimiento/contador`: tareas pendientes más NC pendientes; las propias y todas. */
const cuentaSchema = z.object({ propios: z.number().int(), total: z.number().int() });
export const contadorSchema = z.object({ proyecto: cuentaSchema, auditoria: cuentaSchema });
export type Contador = z.infer<typeof contadorSchema>;

/** `GET /api/seguimiento/<ámbito>/inicial`: los filtros con los que empieza quien ha entrado. Se pueden quitar. */
export const inicialSeguimientoSchema = z.object({
  responsable: z.number().int().optional(),
  calidad: z.number().int().optional(),
});
export type InicialSeguimiento = z.infer<typeof inicialSeguimientoSchema>;
