/** Texts as stored, without escaping: null if missing, empty if stored empty. */
export type Textos<Campo extends string> = Record<Campo, string | null>;

/** In PC_SUB, `observacionesRac` are the comments imported from Word, which the Access stores but never shows. */
export type CampoRac = "racCodigo" | "racNombre" | "observacionesRac";

/** Specific data of a PC or PC_SUB, by tab. */
export type DatosPc = {
  /**
   * `referencia` and `nombreDir` (name and address) are those of the supplier or, in PC_SUB, of the sub-supplier.
   * Calculated, the address is that of `DIRECCION_UTE`, and only if the expediente is not ours as main contractor.
   */
  general: Textos<
    | "refContratoInspeccionOficial"
    | "referencia"
    | "denominacionContrato"
    | "nombreDir"
    | "objetoContrato"
  >;
  detalle: Textos<
    "descripcionMaterialAfectado" | "numPlanoEspecificacion" | "descripcionPropuestaCambio"
  >;
  /** A text that is not one of the options of the Access marks none. */
  motivos: Record<
    | "motivoCorregirDeficiencias"
    | "motivoMejorarCapacidad"
    | "motivoAumentarNacionalizacion"
    | "motivoMejorarSeguridad"
    | "motivoMejorarFiabilidad"
    | "motivoMejorarCosteEficacia"
    | "motivoOtros"
    | "incidenciaSeguridad"
    | "incidenciaFiabilidad"
    | "incidenciaMantenibilidad"
    | "incidenciaIntercambiabilidad"
    | "incidenciaVidaUtilAlmacen"
    | "incidenciaFuncionamientoFuncion",
    boolean
  > &
    Textos<
      | "motivoOtrosDetalle"
      | "incidenciaCoste"
      | "incidenciaPlazo"
      | "impactoClasificacion"
      | "cambioAfectaAMaterial"
    >;
  /** Signatures of the supplier or, in PC_SUB, of the sub-supplier. */
  aprobacion: Textos<"firmaOficinaTecnicaNombre" | "firmaRepresentanteNombre">;
  autoridad: Textos<
    | "obsAprobacionAutoridadDiseno"
    | "nombreAutoridadDiseno"
    | "decisionFinal"
    | "obsDecisionFinal"
    | "nombreFirmanteFinal"
  >;
} & (
  | { tipo: "PC"; rac: Textos<CampoRac> }
  | {
      tipo: "PC_SUB";
      rac: Textos<CampoRac | "observacionesRacDelegador" | "racNombreDelegador">;
    }
);
