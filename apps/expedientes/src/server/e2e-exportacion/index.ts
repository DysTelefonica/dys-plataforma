import type { PuertoColaExportacionE2E } from "../e2e.js";
import { insertarFilaColaE2E } from "./exportar.js";

export { crearAdaptadorAvisoE2E } from "./aviso.js";

/** Adaptador real de `PuertoColaExportacionE2E`: la fila «Pendiente» de `insertarFilaColaE2E` (`exportar.ts`). */
export function crearAdaptadorColaE2E(ahora: () => Date): PuertoColaExportacionE2E {
  return {
    async encolar(trx, fila) {
      await insertarFilaColaE2E(trx, ahora(), fila);
    },
  };
}
