import { z } from "zod";

/** Las seis listas de «Mis tareas» del legacy (`EnumTipoTarea`), con el texto que ve la persona. */
export const TAREAS = [
  {
    id: 1,
    nombre: "Estado desconocido",
    descripcion: "Expedientes a los que aplica estado y no tienen ninguno definido.",
    urgencia: "revisar",
    icono: "help",
    primero: "Último",
  },
  {
    id: 2,
    nombre: "A punto de recepcionar",
    descripcion:
      "Contratos y basados cuyo fin de contrato entra en el plazo de aviso. Prepara la recepción.",
    urgencia: "urgente",
    icono: "truck",
    primero: "Próximo",
  },
  {
    id: 3,
    nombre: "Algún hito a punto de recepcionar",
    descripcion:
      "Expedientes con un hito dentro del plazo de aviso. Confirma entrega y documentación.",
    urgencia: "urgente",
    icono: "flag",
    primero: "Próximo",
  },
  {
    id: 4,
    nombre: "Adjudicados sin contrato",
    descripcion: "Adjudicados sin fechas de contrato ni garantía. Completa los datos del contrato.",
    urgencia: "atencion",
    icono: "edit",
    primero: "Más antiguo",
  },
  {
    id: 5,
    nombre: "Adjudicados TSOL sin CodS4H",
    descripcion: "Adjudicados de TSOL a los que falta el código S4H.",
    urgencia: "revisar",
    icono: "euro",
    primero: "Más antiguo",
  },
  {
    id: 6,
    nombre: "En fase de oferta por mucho tiempo",
    descripcion:
      "Ofertas sin decidir desde hace 45 días o más (ni adjudicadas, perdidas ni desestimadas).",
    urgencia: "atencion",
    icono: "clock",
    primero: "Más antiguo",
  },
] as const;

export type TareaId = (typeof TAREAS)[number]["id"];

export const tareaIdSchema = z.coerce.number().pipe(z.literal([1, 2, 3, 4, 5, 6]));

/** Sin miembros una lista está «ok»; con miembros conserva su urgencia propia. */
export const urgenciaSchema = z.enum(["urgente", "atencion", "revisar", "ok"]);
export type Urgencia = z.infer<typeof urgenciaSchema>;

const fechaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const tareasSchema = z.object({
  /** Día de las ventanas (reloj del servidor, Europe/Madrid). */
  hoy: fechaSchema,
  /** La identidad efectiva: con una suplantación, el sujeto. */
  usuario: z.object({ id: z.string(), nombre: z.string() }),
  tareas: z.array(
    z.object({
      id: tareaIdSchema,
      nombre: z.string(),
      descripcion: z.string(),
      recuento: z.number().int(),
      urgencia: urgenciaSchema,
      items: z.array(
        z.object({
          id: z.number().int(),
          codigo: z.string(),
          titulo: z.string(),
          fecha: fechaSchema.nullable(),
        }),
      ),
    }),
  ),
});
export type Tareas = z.infer<typeof tareasSchema>;

export const proximosSchema = z.object({
  desde: fechaSchema,
  hasta: fechaSchema,
  eventos: z.array(
    z.object({
      tipo: z.enum(["hito", "fin_contrato", "fin_garantia"]),
      fecha: fechaSchema,
      id: z.number().int(),
      codigo: z.string(),
      titulo: z.string(),
      detalle: z.string().nullable(),
      organo: z.string().nullable(),
    }),
  ),
});
export type Proximos = z.infer<typeof proximosSchema>;
