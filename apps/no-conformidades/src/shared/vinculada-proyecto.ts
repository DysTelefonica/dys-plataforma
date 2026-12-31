import { z } from "zod";
import {
  type AltaProyecto,
  type CampoAlta,
  type ExpedienteElegible,
  expedienteElegibleSchema,
} from "./alta-proyecto.js";
import { conSaltos } from "./texto.js";

/*
 * El alta de una no conformidad de proyecto vinculada a otra, la original. Rechaza con `RechazoAlta` y, si la crea,
 * responde 201 con `AltaCreada`.
 */

/** Lo que se elige; lo demás lo pone el expediente o se copia de la original. */
export const CAMPOS_ALTA_VINCULADA = [
  "idExpediente",
  "descripcion",
  "fechaApertura",
  "detectadoPor",
] as const satisfies CampoAlta[];

/** A diferencia de la de un alta corriente, se guarda tal cual (NCProyectoOperaciones.cls:651). */
export const descripcionVinculada = z
  .string()
  .overwrite(conSaltos)
  .refine((v) => v.trim() !== "");

/** `POST /api/nc-proyecto/:id/vinculada`. Vale el `detectadoPor` de la original aunque no esté en la lista. */
export type AltaVinculada = Pick<
  AltaProyecto,
  Exclude<(typeof CAMPOS_ALTA_VINCULADA)[number], "detectadoPor">
> & { detectadoPor: string };

/** `GET /api/nc-proyecto/:id/vinculada`: con qué empieza el formulario. Un texto sin valor, "". */
export type InicioVinculada = {
  original: { id: number; codigo: string; fechaApertura: string | null };
  valores: Omit<AltaVinculada, "idExpediente"> & { idExpediente: number | null };
  /** El de la original. */
  expediente: ExpedienteElegible | null;
  /** Lo que se copiará, como está guardado en la original. */
  copiado: {
    causa: string;
    tipo: string;
    entidadResponsable: string;
    requiereControlEficacia: string;
    fechaPrevistaControlEficacia: string | null;
    vehiculo: string;
    acciones: number;
    tareas: number;
    conNota: boolean;
  };
};

const texto = z.string();
const cuantas = z.number().int();
export const inicioVinculadaSchema: z.ZodType<InicioVinculada> = z.object({
  original: z.object({ id: z.number().int(), codigo: texto, fechaApertura: texto.nullable() }),
  valores: z.object({
    idExpediente: z.number().int().nullable(),
    descripcion: texto,
    fechaApertura: texto,
    detectadoPor: texto,
  }),
  expediente: expedienteElegibleSchema.nullable(),
  copiado: z.object({
    causa: texto,
    tipo: texto,
    entidadResponsable: texto,
    requiereControlEficacia: texto,
    fechaPrevistaControlEficacia: texto.nullable(),
    vehiculo: texto,
    acciones: cuantas,
    tareas: cuantas,
    conNota: z.boolean(),
  }),
});
