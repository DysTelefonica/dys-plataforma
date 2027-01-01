import { z } from "zod";
import { racSchema, racSubSchema } from "./datos-pc.js";

/** As stored, without escaping: null if missing, empty if stored empty. Any value is valid, also an unknown option. */
const texto = z.string().nullable();

/** Calculated, the address is that of `DIRECCION_UTE`: in CD_CA_SUB, only after one of the two names. */
const general = z.object({
  refSuministrador: texto,
  refDesviacionesPrevias: texto,
  requiereModificacionContrato: z.boolean(),
});

const detalle = z.object({
  identificacionMaterial: texto,
  numPlanoEspecificacion: texto,
  cantidadPeriodo: texto,
  numSerieLote: texto,
  causaNc: texto,
  descripcionImpactoNc: texto,
});

/** A text that is not one of the options of the Access marks none. */
const motivos = z.object({
  afectaPrestaciones: z.boolean(),
  afectaSeguridad: z.boolean(),
  afectaFiabilidad: z.boolean(),
  afectaVidaUtil: z.boolean(),
  afectaMedioambiente: z.boolean(),
  afectaIntercambiabilidad: z.boolean(),
  afectaMantenibilidad: z.boolean(),
  afectaApariencia: z.boolean(),
  afectaOtros: z.boolean(),
  impactoCoste: texto,
  clasificacionNc: texto,
  /** Of the supplier or, in CD_CA_SUB, of the sub-supplier. Null while `impactoCoste` is missing. */
  esAutoridadDiseno: z.boolean().nullable(),
  identificacionAutoridadDiseno: texto,
  efectoFechaEntrega: texto,
});

/** «Aplica» is not stored: it is true when its signature has a name. */
const aprobacion = z.object({
  firmaAprobacionRespIngenieriaNombre: texto,
  firmaAprobacionRespCalidadNombre: texto,
  firmaAprobacionRespProduccionNombre: texto,
  firmaAprobacionRespDisenioNombre: texto,
  firmaAprobacionRepresentanteSumNombre: texto,
  aplicaRespProduccion: z.boolean(),
  aplicaRespDisenio: z.boolean(),
  aplicaRepresentanteSum: z.boolean(),
});

const autoridad = z.object({
  decisionFinal: texto,
  observacionesFinales: texto,
  nombreFirmanteFinal: texto,
});

const comunes = { detalle, motivos, aprobacion, autoridad };
export const datosCdcaSchema = z.object({
  tipo: z.literal("CD_CA"),
  ...comunes,
  general: general.extend({ numContrato: texto, suministradorNombreDir: texto }),
  rac: racSchema,
});
export const datosCdcaSubSchema = z.object({
  tipo: z.literal("CD_CA_SUB"),
  ...comunes,
  general: general.extend({
    refSubsuministrador: texto,
    suministradorPrincipalNombreDir: texto,
    subsuministradorNombreDir: texto,
  }),
  rac: racSubSchema,
});

/** Specific data of a CD_CA or CD_CA_SUB, by tab. */
export type DatosCdca = z.infer<typeof datosCdcaSchema> | z.infer<typeof datosCdcaSubSchema>;
