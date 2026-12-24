import type { IdentidadBase, ResolverIdentidad } from "./puerto.js";

/**
 * Resolver que siempre devuelve la identidad configurada (una copia en cada llamada).
 * Lanza al crearse si el entorno no es exactamente `development` o `test`.
 */
export function crearIdentidadSimulada<I extends IdentidadBase>({
  entorno,
  identidad,
}: {
  entorno: string | undefined;
  identidad: I;
}): ResolverIdentidad<I> {
  if (entorno !== "development" && entorno !== "test") {
    throw new Error(
      `La identidad simulada solo se permite en development o test (entorno: ${entorno === undefined ? "sin definir" : JSON.stringify(entorno)}).`,
    );
  }
  return async () => structuredClone(identidad);
}
