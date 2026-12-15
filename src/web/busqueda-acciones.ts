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
const enlazarE2e = pendiente("enlazar-e2e", "Enlazar a E2E");
const eliminar: Accion = { id: "eliminar", etiqueta: "Eliminar", escribe: true, operativa: true };
const excel: Accion = { id: "excel", etiqueta: "Excel", escribe: false, operativa: true };

const BARRAS: Record<Lista, Accion[]> = {
  am: [alta, altaDerivado, detalle, cambiarTipo, enlazarE2e, eliminar, excel],
  lo: [alta, altaDerivado, detalle, cambiarTipo, enlazarE2e, eliminar, excel],
  ba: [detalle, cambiarTipo, enlazarE2e, eliminar, excel],
};

export type Rol = { tramitador: boolean; verComo: boolean };

/** Las acciones que ve quien mira la lista: las que escriben, solo si tramita y no está en «Ver como». */
export function accionesDe(lista: Lista, rol: Rol): Accion[] {
  const puedeEscribir = rol.tramitador && !rol.verComo;
  return BARRAS[lista].filter((a) => !a.escribe || puedeEscribir);
}
