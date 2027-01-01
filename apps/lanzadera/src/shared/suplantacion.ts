import { z } from "zod";

export const MOTIVO_MIN = 10;
export const MINUTOS_PERMITIDOS = [15, 30, 60] as const;

/** Sin caracteres de control (NUL, saltos…) y con algo visible: no vale solo espacios de ancho cero. */
const motivoSchema = z
  .string()
  .trim()
  .min(MOTIVO_MIN)
  .max(500)
  .refine((m) => !/\p{Cc}/u.test(m) && /[\p{L}\p{N}\p{P}\p{S}]/u.test(m));

export const iniciarSuplantacionSchema = z.object({
  sujetoId: z.number().int().positive(),
  motivo: motivoSchema,
  minutos: z.union([z.literal(15), z.literal(30), z.literal(60)]),
});
export type IniciarSuplantacion = z.infer<typeof iniciarSuplantacionSchema>;

export const actuarSchema = z.object({ motivo: motivoSchema });

export const modoSchema = z.enum(["ver", "actuar"]);
export type Modo = z.infer<typeof modoSchema>;

const personaSchema = z.object({ id: z.number().int(), nombre: z.string() });

/** La suplantación en curso, tal como la ve la interfaz (`/api/me`). */
export const suplantacionActivaSchema = z.object({
  actor: personaSchema,
  sujeto: personaSchema,
  motivo: z.string(),
  finPrevisto: z.string(),
  modo: modoSchema,
});
export type SuplantacionActiva = z.infer<typeof suplantacionActivaSchema>;

export const respuestaSuplantacionSchema = z.object({ suplantacion: suplantacionActivaSchema });

const aplicacionAbiertaSchema = z.object({ clave: z.string(), nombre: z.string() });

export const resumenSalidaSchema = z.object({
  actor: personaSchema,
  sujeto: personaSchema,
  motivo: z.string(),
  modo: modoSchema,
  inicio: z.string(),
  fin: z.string(),
  duracionSegundos: z.number().int(),
  aplicacionesAbiertas: z.array(aplicacionAbiertaSchema),
  escrituras: z.number().int(),
});
export type ResumenSalida = z.infer<typeof resumenSalidaSchema>;

export const suplantacionHistorialSchema = z.object({
  id: z.number().int(),
  actor: personaSchema,
  sujeto: personaSchema,
  motivo: z.string(),
  inicio: z.string(),
  finPrevisto: z.string(),
  fin: z.string().nullable(),
  duracionSegundos: z.number().int(),
  modo: modoSchema,
  motivoActuar: z.string().nullable(),
  finalizadaPor: z.enum(["actor", "caducada", "revocada"]).nullable(),
  enCurso: z.boolean(),
  aplicacionesAbiertas: z.array(aplicacionAbiertaSchema),
  /** Peticiones de escritura que empezaron y de las que no consta la respuesta. */
  escriturasSinResultado: z.number().int(),
});
export type SuplantacionHistorial = z.infer<typeof suplantacionHistorialSchema>;

export const historialSchema = z.object({
  suplantaciones: z.array(suplantacionHistorialSchema),
  /** Desde cuándo se registran las entradas en aplicaciones; antes de eso no hay datos. `null` si aún no hay ninguna. */
  aplicacionesDesde: z.string().nullable(),
});
export type Historial = z.infer<typeof historialSchema>;

export const personasSchema = z.object({
  personas: z.array(
    z.object({
      id: z.number().int(),
      nombre: z.string(),
      cargo: z.string(),
      email: z.string(),
      esAdmin: z.boolean(),
      /** Activa en el legacy: solo a una persona activa se le puede dar un enlace de acceso. */
      activa: z.boolean(),
    }),
  ),
});
export type Persona = z.infer<typeof personasSchema>["personas"][number];

export const avisoSchema = z.object({
  id: z.number().int(),
  momento: z.string(),
  texto: z.string(),
  leido: z.boolean(),
});
export type Aviso = z.infer<typeof avisoSchema>;

export const avisosSchema = z.object({ avisos: z.array(avisoSchema), noLeidos: z.number().int() });
export type Avisos = z.infer<typeof avisosSchema>;
