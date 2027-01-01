import { z } from "zod";
import { esFecha } from "./expediente-dominio.js";

/*
 * Alta de un hito desde la ficha: el cuerpo del `POST /api/expedientes/:id/hitos` y los mensajes de
 * `Form_FormExpedienteHitos.cls:9-88` y `ExpedienteOperaciones.RegistrarHito` (`classes/
 * ExpedienteOperaciones.cls:1743-1836`). Los campos son los de `ExpedienteHito.cls`: Descripción,
 * FechaHito, FechaGarantiaHito e Importe; lo que el legacy llama «vacío» llega como `""`, `null` o ausente.
 */

/** La columna `descripcion` de `tbexpedienteshitos` es `varchar(255)`. */
export const MAX_DESCRIPCION_HITO = 255;

export const MENSAJES_HITOS = {
  soloPerfil: "Solo las personas tramitadoras pueden modificar los hitos del expediente.",
  /** `Form_FormExpedienteHitos.cls:23` y `ExpedienteOperaciones.cls:1785`. */
  fechaObligatoria: "La fecha del hito es obligatoria",
  /** `Form_FormExpedienteHitos.cls:36` y `ExpedienteOperaciones.cls:1781`. */
  descripcionObligatoria: "La Descripción del hito es obligatoria",
  descripcionLarga: `La descripción del hito no puede superar los ${MAX_DESCRIPCION_HITO} caracteres.`,
  finGarantiaNoValida: "La fecha de fin de garantía del hito no es válida.",
  fechaNoValida: "La fecha del hito no es válida.",
  sustituirSinConfirmar:
    "Los hitos de esa fecha no son los que se han confirmado. Revíselos y vuelva a confirmar.",
} as const;

/**
 * `IsDate` para un día `YYYY-MM-DD` que `timestamp` de PostgreSQL y el rango de fechas de Access (año
 * 100 a 9999) aceptan.
 */
export const esDiaDeHito = (valor: string): boolean =>
  esFecha(valor) && Number(valor.slice(0, 4)) >= 100;

/**
 * El valor exacto de `FechaHito` de un hito guardado: un día `YYYY-MM-DD` (a medianoche) o, si tiene
 * hora, `YYYY-MM-DDTHH:MM:SS` (la columna es `timestamp(0)`). Con él se identifica el hito en la baja.
 */
export const esInstanteDeHito = (valor: string): boolean => {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T([01]\d|2[0-3]):[0-5]\d:[0-5]\d)?$/.exec(valor);
  return m !== null && esDiaDeHito(m[1] as string);
};

/** Un hito que se va a sustituir, con lo que ve la persona al confirmarlo. */
const hitoSustituidoSchema = z.strictObject({
  id: z.number().int(),
  descripcion: z.string().nullable(),
  importe: z.number().nullable(),
  /** Como día (`YYYY-MM-DD`), igual que en la ficha, aunque se guardara con hora. */
  finGarantia: z.string().nullable(),
});
export type HitoSustituido = z.infer<typeof hitoSustituidoSchema>;

/** El 409 del alta cuando los hitos de esa fecha no son los confirmados: los que hay ahora. */
export const respuestaSustituirSchema = z.object({ hitos: z.array(hitoSustituidoSchema) });

export const hitoSchema = z.strictObject({
  descripcion: z.string().nullish(),
  fecha: z.string().nullish(),
  finGarantia: z.string().nullish(),
  importe: z.number().finite().nullish(),
  /**
   * Los hitos de esa fecha que la persona ha confirmado sustituir; sin ellos, no se sustituye ninguno. Las
   * versiones anteriores no lo envían o lo envían sin `finGarantia`: se admite para pedirles que recarguen.
   */
  sustituir: z.array(hitoSustituidoSchema.partial({ finGarantia: true })).optional(),
});
export type CuerpoHito = z.infer<typeof hitoSchema>;
