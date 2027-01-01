import type { CampoRac, Textos } from "./datos-pc.js";

/** Specific data of a CD_CA or CD_CA_SUB, by tab. */
export type DatosCdca = {
  /** Calculated, the address is that of `DIRECCION_UTE`: in CD_CA_SUB, only after one of the two names. */
  general: Textos<"refSuministrador" | "refDesviacionesPrevias"> & {
    requiereModificacionContrato: boolean;
  };
  detalle: Textos<
    | "identificacionMaterial"
    | "numPlanoEspecificacion"
    | "cantidadPeriodo"
    | "numSerieLote"
    | "causaNc"
    | "descripcionImpactoNc"
  >;
  /** A text that is not one of the options of the Access marks none. */
  motivos: Record<
    | "afectaPrestaciones"
    | "afectaSeguridad"
    | "afectaFiabilidad"
    | "afectaVidaUtil"
    | "afectaMedioambiente"
    | "afectaIntercambiabilidad"
    | "afectaMantenibilidad"
    | "afectaApariencia"
    | "afectaOtros",
    boolean
  > &
    Textos<
      "impactoCoste" | "clasificacionNc" | "identificacionAutoridadDiseno" | "efectoFechaEntrega"
    > & {
      /** Of the supplier or, in CD_CA_SUB, of the sub-supplier. Null while `impactoCoste` is missing. */
      esAutoridadDiseno: boolean | null;
    };
  /** «Aplica» is not stored: it is true when its signature has a name. */
  aprobacion: Textos<
    | "firmaAprobacionRespIngenieriaNombre"
    | "firmaAprobacionRespCalidadNombre"
    | "firmaAprobacionRespProduccionNombre"
    | "firmaAprobacionRespDisenioNombre"
    | "firmaAprobacionRepresentanteSumNombre"
  > &
    Record<"aplicaRespProduccion" | "aplicaRespDisenio" | "aplicaRepresentanteSum", boolean>;
  autoridad: Textos<"decisionFinal" | "observacionesFinales" | "nombreFirmanteFinal">;
} & (
  | {
      tipo: "CD_CA";
      general: Textos<"numContrato" | "suministradorNombreDir">;
      rac: Textos<CampoRac>;
    }
  | {
      tipo: "CD_CA_SUB";
      general: Textos<
        "refSubsuministrador" | "suministradorPrincipalNombreDir" | "subsuministradorNombreDir"
      >;
      rac: Textos<CampoRac | "observacionesRacDelegador" | "racNombreDelegador">;
    }
);
