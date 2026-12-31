import { useLayoutEffect, useRef } from "react";
import { type NavigateOptions, useLocation, useSearchParams } from "react-router";

/**
 * Los parámetros de la dirección, para las pantallas que guardan en ella sus filtros. `params` son los que se ven;
 * `ultimos()`, los últimos pedidos, aunque la pantalla no se haya repintado todavía: de ellos tiene que partir cada
 * cambio, o dos seguidos se pisan. La función de `setSearchParams` no lo arregla: también recibe los que se ven.
 */
export function useParametros() {
  const [params, setParams] = useSearchParams();
  const { key } = useLocation();
  const pedidos = useRef(params);
  // También al ir atrás o adelante, o al llegar por un enlace. `key` cambia en cada navegación, aunque se vuelva a los
  // mismos parámetros antes de que se pinten los pedidos.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` solo dice cuándo.
  useLayoutEffect(() => {
    pedidos.current = params;
  }, [params, key]);
  const cambiarParams = (nuevos: URLSearchParams, opciones?: NavigateOptions) => {
    pedidos.current = nuevos;
    setParams(nuevos, opciones);
  };
  return { params, ultimos: () => pedidos.current, cambiarParams };
}
