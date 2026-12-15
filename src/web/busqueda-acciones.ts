import type { Lista } from "./busqueda-listas";

/**
 * Barra de acciones bajo cada lista, en el orden del legacy (`FormExpedientesGestion`, por posición
 * de los botones). Detalle y Excel valen para cualquier perfil; el resto exige tramitador y modo
 * edición. Cada acción se habilita poniendo `operativa` cuando su tarea esté hecha.
 */
export type AccionId =
  | "alta"
  | "alta-derivado"
  | "detalle"
  | "cambiar-tipo"
  | "enlazar-e2e"
  | "eliminar"
  | "excel";

export type Accion = {
  id: AccionId;
  etiqueta: string;
  /** Escribe datos: solo para tramitadores y fuera de «Ver como». */
  escribe: boolean;
  operativa: boolean;
  /** Aviso accesible de una acción que aún no está disponible. */
  proximamente?: string;
};

const PROXIMAMENTE = "Próximamente";
const pendiente = (id: AccionId, etiqueta: string): Accion => ({
  id,
  etiqueta,
  escribe: true,
  operativa: false,
  proximamente: PROXIMAMENTE,
});
const alta = pendiente("alta", "Alta");
const altaDerivado = pendiente("alta-derivado", "Alta Deriv.");
const detalle: Accion = { id: "detalle", etiqueta: "Detalle", escribe: false, operativa: true };
const cambiarTipo: Accion = {
  id: "cambiar-tipo",
  etiqueta: "Cambiar Tipo",
  escribe: true,
  operativa: true,
};
const enlazarE2e: Accion = {
  id: "enlazar-e2e",
  etiqueta: "Enlazar a E2E",
  escribe: true,
  operativa: true,
};
const eliminar: Accion = { id: "eliminar", etiqueta: "Eliminar", escribe: true, operativa: true };
const excel: Accion = { id: "excel", etiqueta: "Excel", escribe: false, operativa: true };

const BARRAS: Record<Lista, Accion[]> = {
  am: [alta, altaDerivado, detalle, cambiarTipo, enlazarE2e, eliminar, excel],
  lo: [alta, altaDerivado, detalle, cambiarTipo, enlazarE2e, eliminar, excel],
  ba: [detalle, cambiarTipo, enlazarE2e, eliminar, excel],
};

/**
 * El título del botón E2E según el estado de la fila pulsada (`RefrescarCaptionEnlaceE2E`,
 * Form_FormExpedientesGestion.cls:3737-3760): «Enlazar a E2E» / «Desvincular de E2E» y, en Lotes, el
 * corto «Enlazar E2E» / «Desvincular E2E» (:3846, :3882, :3918). Sin fila pulsada, el de enlazar.
 */
export function etiquetaE2e(lista: Lista, enlazado: boolean | undefined): string {
  const corto = lista === "lo";
  if (enlazado) return corto ? "Desvincular E2E" : "Desvincular de E2E";
  return corto ? "Enlazar E2E" : "Enlazar a E2E";
}

/** Tras enlazar o desvincular, AM y Lotes vuelven a filtrar (`Filtrar`, :3850-3857 y :3886-3893); Basados no (:3918-3930). */
export const refiltraTrasE2e = (lista: Lista): boolean => lista !== "ba";

export type Rol = { tramitador: boolean; verComo: boolean };

/** Las acciones que ve quien mira la lista: las que escriben, solo si tramita y no está en «Ver como». */
export function accionesDe(lista: Lista, rol: Rol): Accion[] {
  const puedeEscribir = rol.tramitador && !rol.verComo;
  return BARRAS[lista].filter((a) => !a.escribe || puedeEscribir);
}
