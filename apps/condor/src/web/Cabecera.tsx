import { AyudaDrawer } from "@dys/ui/AyudaDrawer";
import { Cabecera as CabeceraComun } from "@dys/ui/Cabecera";
import { consultarMarco } from "@dys/ui/marco";
import { SelectorAplicaciones } from "@dys/ui/SelectorAplicaciones";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import type { Me } from "../shared/me";
import { ARTICULOS_CONDOR, etiquetaPantallaCondor } from "./ayuda/catalogo";
import { Icon } from "./Icon";

const NOMBRE = "Condor";
const ROLES: Record<Me["rol"], string> = {
  administrador: "Administrador",
  calidad: "Calidad",
  tecnico: "Técnico",
};

/** This application does not yet have notifications: the shared bell stays empty. */
const SIN_AVISOS = {
  datos: { noLeidos: 0, avisos: [] },
  leyendo: false,
  falla: false,
  onLeer: () => {},
};

export const claveMarco = (me: Me) => ["marco", me.nombre, me.rol] as const;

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
      logo={<Icon nombre="condor" />}
      titulo={NOMBRE}
      selector={
        marco ? (
          <SelectorAplicaciones nombre={NOMBRE} clave="condor" aplicaciones={marco.aplicaciones} />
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
          articulos={ARTICULOS_CONDOR}
          rutaActual={pathname}
          rol={me.rol}
          etiquetaPantalla={etiquetaPantallaCondor(pathname)}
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
