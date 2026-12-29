import { useQueries } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Me } from "../shared/auth";
import { fetchMe, fetchResumenReal } from "./api";
import {
  type AplicacionReal,
  aplicacionesReales,
  type Lecturas,
  lecturaDeConsulta,
} from "./resumen";

/**
 * La consulta de una aplicación para una persona. La clave lleva a la persona vista, porque el número puede ser el de
 * cada una: al cambiar de persona (`Ver como`, otra sesión) se parte de cero y nunca se enseña lo leído para la anterior.
 * Nada se guarda al dejar de mirarla ni se da por bueno al volver.
 */
export const consultaDeLectura = (usuarioId: number, { clave, ruta }: AplicacionReal) => ({
  queryKey: ["resumen-real", usuarioId, clave],
  queryFn: () => fetchResumenReal(ruta),
  retry: false,
  staleTime: 0,
  gcTime: 0,
  refetchOnMount: "always" as const,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
});

/**
 * El navegador devuelve la página tal como estaba, pero la sesión pudo cambiar mientras tanto (otra persona entró, se
 * empezó o terminó «Ver como», caducó). Solo si sigue siendo la misma persona vista se lee de nuevo; si no, la página se
 * recarga: leer con la identidad de la página pondría el número de una persona bajo el nombre de otra.
 */
export async function alVolverAtras(
  pagina: Me,
  actual: () => Promise<Me | null>,
  releer: () => void,
  recargar: () => void,
): Promise<void> {
  let ahora: Me | null;
  try {
    ahora = await actual();
  } catch {
    return;
  }
  if (ahora?.usuario.id === pagina.usuario.id) releer();
  else recargar();
}

/**
 * Lee los totales reales de las aplicaciones de la persona que se está viendo: todas a la vez, cada una por su
 * cuenta y de fondo. Se lee al abrir el inicio y, a mano, con `reintentar`; no hay sondeo, ni al volver a la
 * ventana. Al volver de otra aplicación con «Atrás», cuando el navegador devuelve la página tal como estaba, se lee de
 * nuevo si sigue siendo la misma persona (si no, se recarga). La clave lleva a la persona vista: al cambiar de persona
 * no se enseña lo leído para la anterior.
 */
export function useLecturasReales(me: Me): {
  lecturas: Lecturas;
  reintentar: (clave: string) => void;
} {
  const reales = aplicacionesReales(me);
  const consultas = useQueries({
    queries: reales.map((real) => consultaDeLectura(me.usuario.id, real)),
  });

  const lecturas: Lecturas = Object.fromEntries(
    reales.map(({ clave }, i) => {
      const c = consultas[i];
      return [clave, c ? lecturaDeConsulta(c) : ({ estado: "cargando" } as const)];
    }),
  );

  useEffect(() => {
    const alVolver = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      void alVolverAtras(
        me,
        fetchMe,
        () => {
          // El marco y el inicio miran las mismas consultas: una sola pregunta.
          for (const c of consultas) void c.refetch({ cancelRefetch: false });
        },
        () => window.location.reload(),
      );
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
