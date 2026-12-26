/** Los diez estados de una No Conformidad: el código que guarda el Access y su título (Entorno.cls:1375-1384). */
export const TITULOS_ESTADO = {
  BORRADA: "Borrada",
  REGISTRADA: "Registrada",
  PLANIFICADA: "Planificada",
  ENEJECUCION: "En ejecución",
  ENEJECUCIONFUERADEPLAZO: "En ejecución fuera de plazo",
  ACSSINTAREAS: "Acciones sin tareas",
  Cerrada: "Cerrada",
  CERRADAPTECE: "Cerrada Pendiente de control de eficacia",
  CERRADAPTECECADUCADA: "Cerrada Pendiente de control de eficacia caducada",
  CERRADACENOCONFORME: "Cerrada con Control de eficacia no conforme",
} as const;

export type EstadoNc = keyof typeof TITULOS_ESTADO;
