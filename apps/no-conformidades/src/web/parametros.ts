import { useLayoutEffect, useRef } from "react";
import { type NavigateOptions, useSearchParams } from "react-router";

/**
 * Los parámetros de la dirección, para las pantallas que guardan en ella sus filtros. `params` son los que se ven;
 * `ultimos()`, los últimos pedidos, aunque la pantalla no se haya repintado todavía: de ellos tiene que partir cada
 * cambio, o dos seguidos se pisan. La función de `setSearchParams` no lo arregla: también recibe los que se ven.
 */
export function useParametros() {
  const [params, setParams] = useSearchParams();
  const pedidos = useRef(params);
  // También al ir atrás o adelante, o al llegar por un enlace.
  useLayoutEffect(() => {
    pedidos.current = params;
  }, [params]);
  const cambiarParams = (nuevos: URLSearchParams, opciones?: NavigateOptions) => {
    pedidos.current = nuevos;
    setParams(nuevos, opciones);
  };
  return { params, ultimos: () => pedidos.current, cambiarParams };
}
