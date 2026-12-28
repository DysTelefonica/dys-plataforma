import { z } from "zod";
import { claveAplicacionSchema, columnaSchema, fechaSchema, tipoVinculoSchema } from "./tablero.js";

/*
 * Contrato del informe de `GET /api/informe`, formato `version: 1`. Es la única fuente de cifras del informe
 * de dirección, del panel HTML y del JSON que lee quien lo automatice: las cifras se calculan una vez en el
 * servidor y ningún cliente las recalcula. Los campos nuevos que no rompan lo existente no cambian
 * `version`; quitar, renombrar o cambiar el significado de uno sí.
 *
 * Todas las fechas son días `AAAA-MM-DD` en el huso Europe/Madrid, salvo `generadoEn` (instante ISO 8601).
 */

export const VERSION_INFORME = 1 as const;
/** Sin `desde`, el periodo son los últimos 30 días, contando hoy. */
export const DIAS_PERIODO_POR_DEFECTO = 30;
/** El periodo más largo que admite el informe (para acotar la evolución semanal). */
export const DIAS_PERIODO_MAXIMO = 731;

const dia = fechaSchema;
const entero = z.number().int().min(0);

/** Consulta de `GET /api/informe`. */
export const consultaInformeSchema = z.strictObject({
  desde: dia.optional(),
  hasta: dia.optional(),
  /** Claves separadas por comas; sin él, todas las aplicaciones que quien pide puede ver. */
  aplicacion: z
    .string()
    .transform((c) => c.split(","))
    .pipe(z.array(claveAplicacionSchema).min(1).max(100))
    .optional(),
  /** `true` incluye nombres de personas (solicitantes y resolutores); sin él, ninguno. */
  nombres: z.enum(["true", "false"]).optional(),
  /** `true` añade las issues y PR de cada tarea (`vinculos`). */
  trazabilidad: z.enum(["true", "false"]).optional(),
});

/** Cifras de un conjunto de tareas. Las mismas en el resumen, por aplicación y por persona. */
export const cifrasSchema = z.object({
  /** Aprobadas con fecha de aprobación dentro del periodo (la del último ingreso en «Aprobadas», por ficha o por salto). */
  hechas: entero,
  /** De ellas, las que la administración aprobó con un salto, sin ficha aprobada: no son una prueba superada. */
  hechasSinFicha: entero,
  /** En desarrollo, para prueba o rechazadas: lo que se está haciendo ahora. */
  enCurso: entero,
  /** En «Planificadas»: tienen fecha prevista pero no han empezado. */
  planificadas: entero,
  /** En «Propuestas»: sin planificar. */
  propuestas: entero,
  /** Fecha prevista anterior a hoy y ni aprobada ni descartada. Está contada también en su estado. */
  retrasadas: entero,
});
export type Cifras = z.infer<typeof cifrasSchema>;

export const resumenInformeSchema = cifrasSchema.extend({
  /** Tareas de las aplicaciones del informe, en cualquier estado. */
  total: entero,
  /** Descartadas dentro del periodo (fecha del movimiento «descartar»). */
  descartadas: entero,
  /** Creadas dentro del periodo. */
  creadas: entero,
  /** Sin aprobar ni descartar y sin resolutor asignado. */
  sinAsignar: entero,
});
export type ResumenInforme = z.infer<typeof resumenInformeSchema>;

/** Un enlace a código de una tarea. Solo con `trazabilidad=true`. */
export const vinculoInformeSchema = z.object({
  ronda: entero,
  tipo: tipoVinculoSchema,
  repositorio: z.string(),
  numero: entero,
  url: z.string(),
});

/** Una tarea en una sección. Nunca lleva descripción, comentarios, pantallazos ni autor. */
export const tareaInformeSchema = z.object({
  id: entero,
  /** `DES-0001`. */
  codigo: z.string(),
  aplicacion: z.string(),
  /** Nombre visible de la aplicación (su clave si ya no está configurada). */
  aplicacionNombre: z.string(),
  titulo: z.string(),
  columna: columnaSchema,
  /** Ronda en curso o última; `null` si nunca empezó. */
  ronda: z.number().int().nullable(),
  /** Cuántas rondas lleva. */
  rondas: entero,
  creadaEn: dia,
  fechaPrevista: dia.nullable(),
  fechaRealizacion: dia.nullable(),
  /** Día del último ingreso en «Aprobadas»; `null` si no está aprobada ahora. */
  fechaAprobacion: dia.nullable(),
  /** Aprobada por administración con un salto, sin ficha aprobada en su última ronda. */
  aprobadaSinFicha: z.boolean(),
  /** Día del último ingreso en «Descartadas»; `null` si no está descartada ahora. */
  fechaDescarte: dia.nullable(),
  retrasada: z.boolean(),
  /** Días entre la fecha prevista y hoy si está retrasada; 0 si no. */
  diasRetraso: entero,
  /** `null` si la consulta no pidió nombres; si no, quiénes piden el cambio. */
  solicitantes: z.array(z.string()).nullable(),
  /** `null` si la consulta no pidió nombres; si no, quiénes lo resuelven (vacía si nadie). */
  resolutores: z.array(z.string()).nullable(),
  /** `null` si la consulta no pidió trazabilidad. */
  vinculos: z.array(vinculoInformeSchema).nullable(),
});
export type TareaInforme = z.infer<typeof tareaInformeSchema>;

/** Una semana (de lunes a domingo) del periodo, recortada a `desde` y `hasta`. */
export const semanaSchema = z.object({
  /** El lunes de la semana. */
  semana: dia,
  creadas: entero,
  aprobadas: entero,
  descartadas: entero,
  /** Tareas sin aprobar ni descartar al terminar la semana (o el periodo, si acaba antes). */
  pendientes: entero,
});
export type Semana = z.infer<typeof semanaSchema>;

export const aplicacionInformeSchema = cifrasSchema.extend({
  clave: z.string(),
  nombre: z.string(),
  total: entero,
  descartadas: entero,
  semanas: z.array(semanaSchema),
});

export const personaInformeSchema = cifrasSchema.extend({
  /** Tal como se escribió la primera vez; se agrupa sin distinguir mayúsculas. */
  nombre: z.string(),
});

export const informeSchema = z.object({
  /** Versión del formato de este documento. */
  version: z.literal(VERSION_INFORME),
  generadoEn: z.string(),
  /** Hoy en Europe/Madrid, con el reloj del servidor. */
  hoy: dia,
  /** El periodo de «hecho», de las semanas y de las cifras `creadas` y `descartadas`; ambos extremos incluidos. */
  periodo: z.object({ desde: dia, hasta: dia }),
  /** Las aplicaciones del informe, en el orden de la configuración. */
  aplicaciones: z.array(z.object({ clave: z.string(), nombre: z.string() })),
  nombresIncluidos: z.boolean(),
  trazabilidadIncluida: z.boolean(),
  resumen: resumenInformeSchema,
  /** Aprobadas en el periodo, las más recientes primero. */
  hecho: z.array(tareaInformeSchema),
  /** En desarrollo, para prueba y rechazadas, por columna. */
  enCurso: z.array(tareaInformeSchema),
  loQueFalta: z.object({
    /** Por fecha prevista, la más próxima primero. */
    planificadas: z.array(tareaInformeSchema),
    /** Las más antiguas primero. */
    propuestas: z.array(tareaInformeSchema),
  }),
  /** Fecha prevista vencida, sin aprobar ni descartar, la más atrasada primero. */
  retrasadas: z.array(tareaInformeSchema),
  /** Suma de las semanas de todas las aplicaciones del informe. */
  semanas: z.array(semanaSchema),
  porAplicacion: z.array(aplicacionInformeSchema),
  /** `null` si la consulta no pidió nombres. */
  porSolicitante: z.array(personaInformeSchema).nullable(),
  /** `null` si la consulta no pidió nombres. */
  porResolutor: z.array(personaInformeSchema).nullable(),
});
export type Informe = z.infer<typeof informeSchema>;
