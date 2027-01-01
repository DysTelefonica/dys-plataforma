/** Texts as stored, without escaping: null if missing, empty if stored empty. */
type Textos<Campo extends string> = Record<Campo, string | null>;

/** Specific data of a PC or PC_SUB, by tab. */
export type DatosPc = {
  tipo: "PC" | "PC_SUB";
  /**
   * `referencia` and `nombreDir` (name and address) are those of the supplier or, in PC_SUB, of the sub-supplier.
   * Calculated, `nombreDir` has no address: the Access takes it from its own configuration.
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
};
