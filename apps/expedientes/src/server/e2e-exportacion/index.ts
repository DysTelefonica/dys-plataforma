import type { PuertoColaExportacionE2E } from "../e2e.js";
import type { PuertoEntregaE2E } from "../entrega-e2e/puerto.js";
import { exportarFamiliaE2E } from "./exportar.js";

export { crearAdaptadorAvisoE2E } from "./aviso.js";

/**
 * Adaptador real de `PuertoColaExportacionE2E` (issue #42, odd/tasks/e2e-exportador.md L13-L16).
 * Calca `E2EQueue_EnqueueFamilySnapshot` (ManualE2EExport.bas:71-196): la web registra la fila ya
 * «Enviado» y deja el fichero en la carpeta de entrada de E2E por el puerto de entrega. El camino
 * (ordinal de la secuencia, JSON y hash, INSERT con reintento, hashes y entrega, con su riesgo residual)
 * es `exportarFamiliaE2E` (`exportar.ts`), el mismo del aviso de cambio. Aquí, dentro de la
 * transacción de Enlazar: si falla, se deshace el enlace entero.
 */

export type OpcionesColaE2E = {
  entrega: PuertoEntregaE2E;
  ahora: () => Date;
};

export function crearAdaptadorColaE2E(opciones: OpcionesColaE2E): PuertoColaExportacionE2E {
  return {
    async encolar(trx, solicitud) {
      await exportarFamiliaE2E(trx, opciones, {
        raiz: solicitud.raiz,
        ids: solicitud.miembros.map((m) => m.id),
        tipoOrigen: solicitud.tipoOrigen,
        idUsuario: solicitud.idUsuario,
        usuario: solicitud.usuario,
        escribirHashActual: false,
        operacion: "el enlace",
        log: solicitud.log,
      });
    },
  };
}
