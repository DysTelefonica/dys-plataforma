/*
 * Lo que solo se hace confirmándolo. Sin confirmar, no se guarda nada: 409 con lo que pasa en `error`. Para aceptarlo se
 * repite la petición con lo que dice `confirmar` en la cabecera; si es más de uno, separados por comas.
 */
export const CABECERA_CONFIRMAR = "x-confirmar-cambio";
export type SinConfirmar = {
  error: string;
  codigo: "sin-confirmar";
  confirmar: "borrada" | "evidencia";
};
