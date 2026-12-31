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

/** Lo que le ha pasado a una función desde que se cerró el cuestionario; las demás no llevan marca. */
export const marcaSchema = z.enum(["retirada", "posterior"]);
export const ETIQUETA_MARCA: Record<z.infer<typeof marcaSchema>, string> = {
  retirada: "Ya no existe en el Access 2026-013",
  posterior: "Añadida después del cierre",
};

/** Solo los campos que el formulario HTML original enseña a quien responde. */
export const funcionSchema = z.object({
  id: z.string(),
  area: z.string(),
  nombre: z.string(),
  descripcion: z.string(),
  donde: z.string(),
  quien: z.string(),
  marca: marcaSchema.optional(),
  /** Lo que se preguntó, si después cambió de sentido o de alcance; el nombre, solo si era otro. */
  preguntada: z.object({ nombre: z.string().optional(), descripcion: z.string() }).optional(),
  uso: usoSchema,
});
export type Funcion = z.infer<typeof funcionSchema>;

/** Las añadidas después del cierre no se preguntaron a nadie: no entran en ningún recuento. */
export const sePregunto = (f: Pick<Funcion, "marca">) => f.marca !== "posterior";

/** El texto que se preguntó, con el nombre de entonces delante si era otro; nada si sigue valiendo el actual. */
export const textoPreguntado = ({ preguntada }: Funcion) =>
  preguntada ? [preguntada.nombre, preguntada.descripcion].filter(Boolean).join(". ") : null;

/** El fichero del catálogo: solo lo que se muestra en pantalla. */
export const datosCatalogoSchema = z.object({
  app: z.string(),
  nombre: z.string(),
  version: z.string(),
  fecha: z.string(),
  areas: z.array(areaSchema),
  funciones: z.array(funcionSchema),
});
export type DatosCatalogo = z.infer<typeof datosCatalogoSchema>;

/** Una respuesta guardada: la decisión (o ninguna, si solo hay comentario) y el comentario. */
export const respuestaSchema = z.object({
  decision: decisionSchema.nullable(),
  comentario: z.string().max(COMENTARIO_MAX),
});
export type Respuesta = z.infer<typeof respuestaSchema>;

/** `GET /api/catalogo`: el cuestionario y lo que ya ha respondido quien lo pide. */
export const catalogoSchema = z.object({
  version: z.string(),
  fecha: z.string(),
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
