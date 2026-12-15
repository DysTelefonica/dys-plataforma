import { z } from "zod";

/** Lo que una persona decide sobre una función del legacy en la nueva aplicación web. */
export const decisionSchema = z.enum(["queda", "depreca", "nose"]);
export type Decision = z.infer<typeof decisionSchema>;

export const ETIQUETA_DECISION: Record<Decision, string> = {
  queda: "Se queda",
  depreca: "Se depreca",
  nose: "No lo sé",
};

export const COMENTARIO_MAX = 2000;

export const usoSchema = z.enum(["normal", "escaso", "sin_uso"]);

export const areaSchema = z.object({ id: z.string(), nombre: z.string() });
export type Area = z.infer<typeof areaSchema>;

/** Solo los campos que el formulario HTML original enseña a quien responde. */
export const funcionSchema = z.object({
  id: z.string(),
  area: z.string(),
  nombre: z.string(),
  descripcion: z.string(),
  donde: z.string(),
  quien: z.string(),
  uso: usoSchema,
});
export type Funcion = z.infer<typeof funcionSchema>;

export const MOTIVOS_EXCLUSION = [
  "Propio de Access",
  "Navegación",
  "Manejo de pantalla",
  "Repetida",
] as const;

/** Una función del legacy que no se pregunta, con la razón: así se puede revisar o restaurar. */
export const funcionExcluidaSchema = z.object({
  id: z.string(),
  nombre: z.string(),
  motivo: z.enum(MOTIVOS_EXCLUSION),
});
export type FuncionExcluida = z.infer<typeof funcionExcluidaSchema>;

/** El fichero del catálogo: el contenido de `expedientes.json` del blueprint, reducido. */
export const datosCatalogoSchema = z.object({
  app: z.string(),
  nombre: z.string(),
  version: z.string(),
  fecha: z.string(),
  fuente: z.string(),
  origen: z.string(),
  /** La regla con la que se eligieron las funciones del cuestionario. */
  criterio: z.string(),
  areas: z.array(areaSchema),
  funciones: z.array(funcionSchema),
  /** No se envía a la interfaz: solo deja trazable lo que se sacó del catálogo original. */
  excluidas: z.array(funcionExcluidaSchema),
});
export type DatosCatalogo = z.infer<typeof datosCatalogoSchema>;

/** Una respuesta guardada: la decisión (o ninguna, si solo hay comentario) y el comentario. */
export const respuestaSchema = z.object({
  decision: decisionSchema.nullable(),
  comentario: z.string().max(COMENTARIO_MAX),
});
export type Respuesta = z.infer<typeof respuestaSchema>;

/** Cuerpo de `PUT /api/catalogo/respuestas/:funcionId`: el estado completo de la función. */
export const guardarRespuestaSchema = z.object({
  decision: decisionSchema.nullable(),
  comentario: z
    .string()
    .trim()
    .max(COMENTARIO_MAX)
    // Sin caracteres de control (NUL, que Postgres rechaza, escape…), como el motivo de una
    // suplantación; el comentario es multilínea, así que se permiten tabulador y saltos de línea.
    .refine((c) => !/[^\P{Cc}\t\n\r]/u.test(c))
    .default(""),
});
export type GuardarRespuesta = z.input<typeof guardarRespuestaSchema>;

export const terminadoSchema = z.object({ terminado: z.boolean() });

/** `GET /api/catalogo`: el cuestionario y lo que ya ha respondido quien lo pide. */
export const catalogoSchema = z.object({
  version: z.string(),
  fecha: z.string(),
  fuente: z.string(),
  areas: z.array(areaSchema),
  funciones: z.array(funcionSchema),
  respuestas: z.record(z.string(), respuestaSchema),
  terminado: z.boolean(),
});
export type Catalogo = z.infer<typeof catalogoSchema>;

const comentarioSchema = z.object({
  persona: z.string(),
  decision: decisionSchema.nullable(),
  texto: z.string(),
});

export const resultadoFuncionSchema = z.object({
  id: z.string(),
  queda: z.number().int(),
  depreca: z.number().int(),
  nose: z.number().int(),
  sinRespuesta: z.number().int(),
  comentarios: z.array(comentarioSchema),
});
export type ResultadoFuncion = z.infer<typeof resultadoFuncionSchema>;

export const progresoPersonaSchema = z.object({
  id: z.number().int(),
  nombre: z.string(),
  respondidas: z.number().int(),
  terminado: z.boolean(),
  terminadoEn: z.string().nullable(),
});
export type ProgresoPersona = z.infer<typeof progresoPersonaSchema>;

/** `GET /api/catalogo/resultados` (solo administradores). */
export const resultadosSchema = z.object({
  version: z.string(),
  totalFunciones: z.number().int(),
  personas: z.array(progresoPersonaSchema),
  funciones: z.array(resultadoFuncionSchema),
});
export type Resultados = z.infer<typeof resultadosSchema>;
