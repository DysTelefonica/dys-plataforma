import { z } from "zod";

/** As stored, without escaping: null if missing, empty if stored empty. Any value is valid, also an unknown option. */
const texto = z.string().nullable();

const general = z.object({
  /**
   * `referencia` and `nombreDir` (name and address) are those of the supplier or, in PC_SUB, of the sub-supplier.
   * Calculated, the address is that of `DIRECCION_UTE`, and only if the expediente is not ours as main contractor.
   */
  refContratoInspeccionOficial: texto,
  referencia: texto,
  denominacionContrato: texto,
  nombreDir: texto,
  objetoContrato: texto,
});

const detalle = z.object({
  descripcionMaterialAfectado: texto,
  numPlanoEspecificacion: texto,
  descripcionPropuestaCambio: texto,
});

/** A text that is not one of the options of the Access marks none. */
const motivos = z.object({
  motivoCorregirDeficiencias: z.boolean(),
  motivoMejorarCapacidad: z.boolean(),
  motivoAumentarNacionalizacion: z.boolean(),
  motivoMejorarSeguridad: z.boolean(),
  motivoMejorarFiabilidad: z.boolean(),
  motivoMejorarCosteEficacia: z.boolean(),
  motivoOtros: z.boolean(),
  motivoOtrosDetalle: texto,
  incidenciaCoste: texto,
  incidenciaPlazo: texto,
  incidenciaSeguridad: z.boolean(),
  incidenciaFiabilidad: z.boolean(),
  incidenciaMantenibilidad: z.boolean(),
  incidenciaIntercambiabilidad: z.boolean(),
  incidenciaVidaUtilAlmacen: z.boolean(),
  incidenciaFuncionamientoFuncion: z.boolean(),
  impactoClasificacion: texto,
  cambioAfectaAMaterial: texto,
});

/** Signatures of the supplier or, in PC_SUB, of the sub-supplier. */
const aprobacion = z.object({ firmaOficinaTecnicaNombre: texto, firmaRepresentanteNombre: texto });

/** In PC_SUB, `observacionesRac` are the comments imported from Word, which the Access stores but never shows. */
export const racSchema = z.object({ racCodigo: texto, racNombre: texto, observacionesRac: texto });
export const racSubSchema = racSchema.extend({
  observacionesRacDelegador: texto,
  racNombreDelegador: texto,
});

const autoridad = z.object({
  obsAprobacionAutoridadDiseno: texto,
  nombreAutoridadDiseno: texto,
  decisionFinal: texto,
  obsDecisionFinal: texto,
  nombreFirmanteFinal: texto,
});

const comunes = { general, detalle, motivos, aprobacion, autoridad };
export const datosPcSchema = z.object({ tipo: z.literal("PC"), ...comunes, rac: racSchema });
export const datosPcSubSchema = z.object({
  tipo: z.literal("PC_SUB"),
  ...comunes,
  rac: racSubSchema,
});

/** Specific data of a PC or PC_SUB, by tab. */
export type DatosPc = z.infer<typeof datosPcSchema> | z.infer<typeof datosPcSubSchema>;
