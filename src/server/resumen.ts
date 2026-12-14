import type { ResumenApp } from "../shared/resumen.js";

/**
 * Origen de los datos de resumen de una aplicación. Hoy lo implementa `resumen-sintetico.ts`;
 * las llamadas reales a `GET /api/resumen` de cada aplicación lo sustituirán sin tocar la ruta.
 * Si `obtener` falla, la ruta lo trata como `no_disponible`.
 */
export type ProveedorResumen = {
  obtener(clave: string, ahora: Date): Promise<ResumenApp>;
};
