import type { NodoBusqueda } from "../shared/busqueda";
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

const alta: Accion = { id: "alta", etiqueta: "Alta", escribe: true, operativa: true };
const altaDerivado: Accion = {
  id: "alta-derivado",
  etiqueta: "Alta Deriv.",
  escribe: true,
  operativa: true,
};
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

/**
 * Adónde llevan «Alta» y «Alta Deriv.» (`null`: deshabilitada). Como `FormExpedientesGestion`:
 * - «Alta» en AM abre la elección de AM, Lote o Expediente individual (`ComandoAltaAMoC_Click`,
 *   :853-864); en Lotes, el alta de un lote sin AM (`ComandoAltaLote_Click`, :919-930).
 * - «Alta Deriv.» en AM, con un Acuerdo Marco pulsado, ofrece Lote o Contrato basado (:2485-2529); en
 *   Lotes, con un lote pulsado, el Contrato basado del lote (:2533). Para un expediente individual no
 *   se ofrece (el legacy lo rehabilita por error, `docs/defectos-legacy.md`).
 */
export function destinoAlta(
  lista: Lista,
  accion: "alta" | "alta-derivado",
  pulsado: Pick<NodoBusqueda, "id" | "tipo"> | undefined,
): string | null {
  if (lista === "ba") return null;
  if (accion === "alta")
    return lista === "am" ? "/expedientes/nuevo" : "/expedientes/nuevo?tipo=lote";
  if (lista === "am")
    return pulsado?.tipo === "AM" ? `/expedientes/nuevo?padre=${pulsado.id}` : null;
  return pulsado?.tipo === "L" ? `/expedientes/nuevo?tipo=basado&padre=${pulsado.id}` : null;
}
