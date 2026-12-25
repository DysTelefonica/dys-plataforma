import { z } from "zod";
import {
  type Cuestionario,
  catalogoSchema,
  decisionSchema,
  type Respuesta,
  type ResumenCatalogo,
} from "../shared/catalogo";

export const respuestaSchema = z.object({
  decision: decisionSchema.nullable(),
  comentario: z.string(),
}) satisfies z.ZodType<Respuesta>;

/** `GET /api/catalogos`. */
export const listaCatalogosSchema = z.array(
  z.object({
    clave: z.string(),
    nombre: z.string(),
    totalFunciones: z.number().int(),
    respondidas: z.number().int(),
    terminado: z.boolean(),
  }),
) satisfies z.ZodType<ResumenCatalogo[]>;

const { nombre, version, fecha, areas, funciones } = catalogoSchema.shape;
/** `GET /api/catalogos/:aplicacion`. */
export const cuestionarioSchema = z.object({
  nombre,
  version,
  fecha,
  areas,
  funciones,
  respuestas: z.record(z.string(), respuestaSchema),
  terminado: z.boolean(),
}) satisfies z.ZodType<Cuestionario>;
