import type { Me } from "../shared/auth";

/** «Ver como» es solo lectura: ahí «Mostrar estado» cambia la vista, pero no se guarda en la preferencia de la persona. */
export const seGuarda = (me: Pick<Me, "suplantacion">): boolean => me.suplantacion?.modo !== "ver";

/** La preferencia es del sujeto (con una suplantación, la persona vista): su caché y su elección local no se comparten con otra identidad. */
export const claveMostrarEstado = (me: Pick<Me, "usuario" | "suplantacion">): string[] => [
  "mostrar-estado",
  me.suplantacion?.sujeto.id ?? me.usuario.id,
];

/**
 * Lo que se muestra: la elección hecha en esta pantalla; mientras no haya, la preferencia guardada;
 * y mientras ésta carga o si falla la lectura, el valor por defecto del legacy («Sí»).
 */
export const valorMostrado = (local: boolean | null, guardado: boolean | undefined): boolean =>
  local ?? guardado ?? true;

/** Como el legacy al abrir la búsqueda (`RegistrarMostrarEstado("Sí")`): si la persona no tiene fila, se guarda «Sí» una vez. */
export const debeRegistrarPorDefecto = (
  me: Pick<Me, "suplantacion">,
  guardado: boolean | undefined,
): boolean => guardado === false && seGuarda(me);
