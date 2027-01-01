import { z } from "zod";
import { datosCdcaSchema, datosCdcaSubSchema } from "./datos-cdca.js";
import { datosPcSchema, datosPcSubSchema } from "./datos-pc.js";

/** The six tabs, the same for the four types. */
const pestanaSchema = z.enum(["general", "detalle", "motivos", "aprobacion", "rac", "autoridad"]);
export type Pestana = z.infer<typeof pestanaSchema>;

const cabecera = {
  /** The one that the Access opens in the current state. */
  pestanaInicial: pestanaSchema,
  /** If false, nothing is stored yet: `general` has what the Access calculates, and the rest is empty. */
  guardados: z.boolean(),
  /** Comments of the banner «RECHAZADO POR CALIDAD», only in Modificación. Null without banner. */
  rechazoCalidad: z.string().nullable(),
};

/** `GET /api/solicitudes/:id/datos`. The fields of each tab depend on `tipo`. */
export const datosSolicitudSchema = z.discriminatedUnion("tipo", [
  datosPcSchema.extend(cabecera),
  datosPcSubSchema.extend(cabecera),
  datosCdcaSchema.extend(cabecera),
  datosCdcaSubSchema.extend(cabecera),
]);
export type DatosSolicitud = z.infer<typeof datosSolicitudSchema>;
