import { useQueries } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Me } from "../shared/auth";
import { fetchResumenReal } from "./api";
import { aplicacionesReales, type Lecturas, lecturaDeConsulta } from "./resumen";

/**
 * Lee los totales reales de las aplicaciones de la persona que se está viendo: todas a la vez, cada una por su
 * cuenta y de fondo. Se lee al abrir el inicio y, a mano, con `reintentar`; no hay sondeo, ni al volver a la
 * ventana. Al volver de otra aplicación con «Atrás», cuando el navegador devuelve la página tal como estaba, se lee de
 * nuevo. La clave lleva a la persona vista: al cambiar de persona no se enseña lo leído para la anterior.
 */
export function useLecturasReales(me: Me): {
  lecturas: Lecturas;
  reintentar: (clave: string) => void;
} {
  const reales = aplicacionesReales(me);
  const consultas = useQueries({
    queries: reales.map(({ clave, ruta }) => ({
      queryKey: ["resumen-real", me.usuario.id, clave],
      queryFn: () => fetchResumenReal(ruta),
      retry: false,
      staleTime: 0,
      gcTime: 0,
      refetchOnMount: "always" as const,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    })),
  });

  const lecturas: Lecturas = Object.fromEntries(
    reales.map(({ clave }, i) => {
      const c = consultas[i];
      return [clave, c ? lecturaDeConsulta(c) : ({ estado: "cargando" } as const)];
    }),
  );

  useEffect(() => {
    const alVolver = (e: PageTransitionEvent) => {
      if (e.persisted) for (const c of consultas) void c.refetch();
    };
    window.addEventListener("pageshow", alVolver);
    return () => window.removeEventListener("pageshow", alVolver);
  });

  return {
    lecturas,
    reintentar: (clave) => {
      const i = reales.findIndex((r) => r.clave === clave);
      void consultas[i]?.refetch();
    },
  };
}
