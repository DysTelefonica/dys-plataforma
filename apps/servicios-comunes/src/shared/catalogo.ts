import { z } from "zod";
import { sinInvisibles } from "./tablero.js";

/**
 * Catálogo de funciones de una aplicación (`catalogo/<app>.json`): lo que ve la persona usuaria y nada más. Se genera
 * fuera de este repositorio y no se escribe a mano. Es estricto: un campo de más es un error, no se ignora.
 */
const texto = z.string().min(1);

export const catalogoSchema = z
  .strictObject({
    app: texto,
    nombre: texto,
    version: texto,
    fecha: z.iso.date(),
    /** SHA-256 del catálogo completo del que sale. */
    huella: z.string().regex(/^[0-9a-f]{64}$/),
    areas: z.array(z.strictObject({ id: texto, nombre: texto })).min(1),
    funciones: z
      .array(
        z.strictObject({
          id: z.string().regex(/^[A-Z]+-\d{3}$/),
          area: texto,
          nombre: texto,
          descripcion: texto,
          donde: texto,
          quien: texto,
          uso: texto,
        }),
      )
      .min(1),
  })
  .superRefine((catalogo, ctx) => {
    const areas = new Set(catalogo.areas.map((a) => a.id));
    if (areas.size !== catalogo.areas.length) {
      ctx.addIssue({ code: "custom", path: ["areas"], message: "área repetida" });
    }
    const vistas = new Set<string>();
    catalogo.funciones.forEach((f, i) => {
      if (vistas.has(f.id)) {
        ctx.addIssue({ code: "custom", path: ["funciones", i, "id"], message: "id repetido" });
      }
      if (!areas.has(f.area)) {
        ctx.addIssue({
          code: "custom",
          path: ["funciones", i, "area"],
          message: "área desconocida",
        });
      }
      vistas.add(f.id);
    });
  });
export type Catalogo = z.infer<typeof catalogoSchema>;
export type Funcion = Catalogo["funciones"][number];

/** Lo que una persona decide sobre una función en la nueva aplicación web. */
export const decisionSchema = z.enum(["queda", "depreca", "nose"]);
export type Decision = z.infer<typeof decisionSchema>;

export const ETIQUETA_DECISION: Record<Decision, string> = {
  queda: "Se queda",
  depreca: "Se depreca",
  nose: "No lo sé",
};

export const COMENTARIO_MAX = 2000;

/** La decisión (o ninguna, si solo hay comentario) y el comentario. */
export type Respuesta = { decision: Decision | null; comentario: string };

/** Cuerpo de `PUT …/respuestas/:funcionId`: el estado completo de la función. */
export const guardarRespuestaSchema = z.strictObject({
  decision: decisionSchema.nullable(),
  comentario: z
    .string()
    .trim()
    .max(COMENTARIO_MAX)
    // Sin caracteres de control (PostgreSQL rechaza el NUL); es multilínea: valen tabulador y saltos de línea.
    .refine((c) => !/[^\P{Cc}\t\n\r]/u.test(c))
    .refine(sinInvisibles)
    .default(""),
});

export const terminadoSchema = z.strictObject({ terminado: z.boolean() });

/** `GET /api/catalogos`: los catálogos que la persona puede responder. */
export type ResumenCatalogo = {
  clave: string;
  nombre: string;
  totalFunciones: number;
  respondidas: number;
  terminado: boolean;
};

/** `GET /api/catalogos/:aplicacion`: el cuestionario y lo que ya ha respondido quien lo pide. */
export type Cuestionario = Pick<
  Catalogo,
  "nombre" | "version" | "fecha" | "areas" | "funciones"
> & {
  respuestas: Record<string, Respuesta>;
  terminado: boolean;
};

export type ResultadoFuncion = {
  id: string;
  queda: number;
  depreca: number;
  nose: number;
  sinRespuesta: number;
  comentarios: { persona: string; decision: Decision | null; texto: string }[];
};

export type ProgresoPersona = {
  id: string;
  nombre: string;
  respondidas: number;
  terminado: boolean;
};

/**
 * `GET /api/catalogos/:aplicacion/resultados` (administrador general). `personas` son las que han participado:
 * este servicio no sabe quién más podría hacerlo.
 */
export type Resultados = Pick<Cuestionario, "nombre" | "version" | "areas" | "funciones"> & {
  personas: ProgresoPersona[];
  resultados: ResultadoFuncion[];
};
