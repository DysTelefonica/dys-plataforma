import type { ResponsableCalidadSeguridad } from "../shared/ficha";
import type { OpcionCombo } from "../shared/registrar";

/** Excluye del selector los usuarios que ya figuran asignados en el bloque, manteniendo el orden. */
export function candidatosDisponibles(
  opciones: readonly OpcionCombo[],
  filas: readonly ResponsableCalidadSeguridad[],
): OpcionCombo[] {
  if (filas.length === 0) return [...opciones];
  const asignados = new Set(filas.map((f) => f.idUsuario));
  return opciones.filter((op) => !asignados.has(op.id));
}
