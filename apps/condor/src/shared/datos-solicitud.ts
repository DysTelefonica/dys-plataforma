import type { DatosCdca } from "./datos-cdca.js";
import type { DatosPc } from "./datos-pc.js";

/** The six tabs, the same for the four types. */
export type Pestana = "general" | "detalle" | "motivos" | "aprobacion" | "rac" | "autoridad";

/** `GET /api/solicitudes/:id/datos`. The fields of each tab depend on `tipo`. */
export type DatosSolicitud = {
  /** The one that the Access opens in the current state. */
  pestanaInicial: Pestana;
  /** If false, nothing is stored yet: `general` has what the Access calculates, and the rest is empty. */
  guardados: boolean;
  /** Comments of the banner «RECHAZADO POR CALIDAD», only in Modificación. Null without banner. */
  rechazoCalidad: string | null;
} & (DatosPc | DatosCdca);
