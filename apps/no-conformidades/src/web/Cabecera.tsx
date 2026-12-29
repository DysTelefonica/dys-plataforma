import { AyudaDrawer } from "@dys/ui/AyudaDrawer";
import { Cabecera as CabeceraComun } from "@dys/ui/Cabecera";
import { consultarMarco } from "@dys/ui/marco";
import { SelectorAplicaciones } from "@dys/ui/SelectorAplicaciones";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import type { Me } from "../shared/me";
import { ARTICULOS_NO_CONFORMIDADES, etiquetaPantallaNc } from "./ayuda/catalogo";
import { Icon } from "./Icon";

const NOMBRE = "No Conformidades";
const ROLES: Record<Me["rol"], string> = {
  administrador: "Administrador",
  calidad: "Calidad",
  tecnico: "Técnico",
};

/** Esta aplicación todavía no tiene avisos: la campana común se queda vacía. */
const SIN_AVISOS = {
  datos: { noLeidos: 0, avisos: [] },
  leyendo: false,
  falla: false,
  onLeer: () => {},
};

/**
 * Una vez por persona vista, y de nuevo al empezar, cambiar de modo o terminar de ver o actuar como otra, sin guardar
 * la anterior.
 */
export const claveMarco = (me: Me) =>
  ["marco", me.nombre, me.suplantacion?.actor ?? null, me.suplantacion?.modo ?? null] as const;

/**
 * Con las aplicaciones que cuenta la Lanzadera, su botón ocupa el sitio de la marca. Mientras llegan, o si no contesta,
 * la marca enlazada y «Volver a la Lanzadera».
 */
export function Cabecera({ me }: { me: Me }) {
  const { pathname } = useLocation();
  const { data: marco } = useQuery({
    queryKey: claveMarco(me),
    queryFn: () => consultarMarco(),
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return (
    <CabeceraComun
      inicio={import.meta.env.BASE_URL}
      etiquetaInicio={`${NOMBRE}, inicio`}
      logo={<Icon nombre="nc" />}
      titulo={NOMBRE}
      selector={
        marco ? (
          <SelectorAplicaciones nombre={NOMBRE} clave="nc" aplicaciones={marco.aplicaciones} />
        ) : undefined
      }
      centro={
        marco ? undefined : (
          <nav aria-label="Lanzadera">
            <a href="/">Volver a la Lanzadera</a>
          </nav>
        )
      }
      acciones={
        <AyudaDrawer
          articulos={ARTICULOS_NO_CONFORMIDADES}
          rutaActual={pathname}
          rol={me.rol}
          etiquetaPantalla={etiquetaPantallaNc(pathname)}
          etiquetaRol={ROLES[me.rol]}
          enlace={({ destino, className, ariaLabel, children }) => (
            <Link
              to={destino}
              state={{ desde: pathname }}
              className={className}
              aria-label={ariaLabel}
            >
              {children}
            </Link>
          )}
        />
      }
      avisos={SIN_AVISOS}
      modoOscuro
      persona={{ nombre: me.nombre, detalle: ROLES[me.rol] }}
    />
  );
}
