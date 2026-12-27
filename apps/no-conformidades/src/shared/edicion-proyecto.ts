import { z } from "zod";
import {
  type AltaProyecto,
  altaProyectoSchema,
  type CampoAlta,
  type ExpedienteElegible,
} from "./alta-proyecto.js";

/** Lo que se cambia en una vinculada; lo demás es de su original y el jefe de proyecto lo pone el expediente. */
export const CAMPOS_VINCULADA = [
  "idExpediente",
  "descripcion",
  "detectadoPor",
  "concesion",
  "fechaApertura",
  "responsableCalidad",
] as const satisfies CampoAlta[];

/** Los campos del alta como están guardados: un texto o una fecha sin valor, "". */
export type ValoresNc = {
  [C in CampoAlta]: AltaProyecto[C] extends number ? number | null : string;
};

/** `GET /api/nc-proyecto/:id/edicion`. */
export type EdicionNc = {
  codigo: string;
  /** La original, si es una vinculada. */
  vinculadaA: { id: number; codigo: string } | null;
  valores: ValoresNc;
  expediente: ExpedienteElegible | null;
};

/** `PUT /api/nc-proyecto/:id`: los `valores` que dio la edición al abrirla y los que se quieren guardar. */
export const edicionNcSchema = z.object({
  base: z.record(altaProyectoSchema.keyof(), z.union([z.string(), z.number(), z.null()])),
  // Se comprueban campo a campo, como en el alta.
  valores: z.looseObject({}).catch({}),
});

/** El 200. Los estados, con el código que se guarda. */
export type NcGuardada = { codigo: string; estadoAntes: string | null; estado: string | null };

/** El 409 cuando otra persona la ha cambiado: quién y cuándo, según el histórico, y lo que hay ahora. */
export type Cambiada<T> = {
  error: string;
  codigo: "cambiada";
  quien: string | null;
  /** AAAA-MM-DDTHH:MM:SS, hora de Madrid. */
  cuando: string | null;
} & T;
export type NcCambiada = Cambiada<{ valores: ValoresNc }>;
