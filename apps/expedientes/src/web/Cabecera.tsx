import { AyudaDrawer } from "@dys/ui/AyudaDrawer";
import { Cabecera as CabeceraComun } from "@dys/ui/Cabecera";
import type { Marco } from "@dys/ui/marco";
import { SelectorAplicaciones } from "@dys/ui/SelectorAplicaciones";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, useLocation } from "react-router";
import type { Me } from "../shared/auth";
import { useAvisos } from "./Avisos";
import { cerrarSesion } from "./api";
import {
  ARTICULOS_EXPEDIENTES,
  ETIQUETAS_ROL,
  etiquetaPantallaExpedientes,
  rolDeAyuda,
} from "./ayuda/catalogo";
import { Icon } from "./Icon";

/**
 * `marco` es lo que cuenta la Lanzadera de la persona vista; `undefined` mientras llega y `null` si no contesta. Sin
 * él, la marca sigue enlazada y «Volver a la Lanzadera» sigue en la cabecera.
 */
export function Cabecera({ me, marco }: { me: Me; marco?: Marco | null }) {
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const rol = rolDeAyuda(me);
  const avisos = useAvisos();
  const salir = useMutation({
    mutationFn: cerrarSesion,
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["avisos"] });
      queryClient.removeQueries({ queryKey: ["personas"] });
      queryClient.setQueryData(["me"], null);
    },
  });
  const conSelector = me.porLanzadera && marco;

  return (
    <CabeceraComun
      inicio="/"
      etiquetaInicio="Expedientes, inicio"
      logo={<Icon nombre="file" />}
      titulo="Expedientes"
      selector={
        conSelector ? (
          <SelectorAplicaciones
            nombre="Expedientes"
            clave="expedientes"
            aplicaciones={marco.aplicaciones}
          />
        ) : undefined
      }
      enlace={({ destino, className, ariaLabel, children }) => (
        <Link className={className} to={destino} aria-label={ariaLabel}>
          {children}
        </Link>
      )}
      centro={
        <>
          {me.esAdmin && !me.suplantacion && !me.porLanzadera && (
            <nav aria-label="Administración">
              <NavLink to="/admin/personas">Personas</NavLink>
            </nav>
          )}
          {me.porLanzadera && !conSelector && (
            <nav aria-label="Lanzadera">
              <a href="/">Volver a la Lanzadera</a>
            </nav>
          )}
        </>
      }
      avisos={avisos}
      modoOscuro
      acciones={
        <AyudaDrawer
          articulos={ARTICULOS_EXPEDIENTES}
          rutaActual={pathname}
          rol={rol}
          etiquetaPantalla={etiquetaPantallaExpedientes(pathname)}
          etiquetaRol={ETIQUETAS_ROL[rol]}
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
      persona={{ nombre: me.usuario.nombre, detalle: me.perfil }}
      onSalir={me.porLanzadera ? undefined : () => salir.mutate()}
      saliendo={salir.isPending}
    />
  );
}
