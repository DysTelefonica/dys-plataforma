import { AyudaDrawer } from "@dys/ui/AyudaDrawer";
import { Cabecera as CabeceraComun } from "@dys/ui/Cabecera";
import type { AplicacionMarco } from "@dys/ui/marco";
import { SelectorAplicaciones } from "@dys/ui/SelectorAplicaciones";
import type { ServiciosComunes } from "@dys/ui/servicios-comunes";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import type { Me } from "../shared/auth";
import { useAvisos } from "./Avisos";
import { cerrarSesion } from "./api";
import {
  ARTICULOS_LANZADERA,
  ETIQUETAS_ROL,
  etiquetaPantallaLanzadera,
  rolDeAyuda,
} from "./ayuda/catalogo";
import { CambiarContrasena } from "./CambiarContrasena";
import { Icon } from "./Icon";
import { Candado, enSoloLectura, explicacionBloqueo } from "./SoloLectura";

/** Acción de escritura bloqueada en «Ver como»: se puede enfocar para leer por qué. */
function BotonBloqueado({
  icono,
  nombre,
  accion,
}: {
  icono: "catalog";
  nombre: string;
  accion: string;
}) {
  const explicacion = explicacionBloqueo(accion);
  return (
    <button className="iconbtn wb" type="button" aria-disabled="true" title={explicacion}>
      <Icon nombre={icono} />
      <Candado />
      <span className="sr">
        {nombre}. {explicacion}
      </span>
    </button>
  );
}

/** Las aplicaciones de la persona como las enseña el panel: primero las que tienen web, como en el resto de aplicaciones. */
function aplicacionesDelPanel({ aplicaciones }: Me): AplicacionMarco[] {
  const lista = aplicaciones.map(({ clave, nombre, url }) => ({
    clave,
    nombre,
    url,
    estado: url ? ("web" as const) : ("access" as const),
  }));
  return [...lista.filter((a) => a.url), ...lista.filter((a) => !a.url)];
}

export function Cabecera({ me, servicios }: { me: Me; servicios: ServiciosComunes }) {
  const bloqueado = enSoloLectura(me);
  const { pathname } = useLocation();
  const rol = rolDeAyuda(me);
  const avisos = useAvisos(me, servicios);
  const buscador = useRef<HTMLInputElement>(null);
  const [cambiando, setCambiando] = useState(false);
  const salir = useMutation({
    mutationFn: cerrarSesion,
    // Al recargar no queda en memoria nada de la persona que sale.
    onSuccess: () => window.location.reload(),
  });

  // "/" enfoca el buscador, salvo que ya se esté escribiendo en un campo.
  useEffect(() => {
    function atajo(e: KeyboardEvent) {
      const activo = document.activeElement?.tagName ?? "";
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(activo)) return;
      e.preventDefault();
      buscador.current?.focus();
    }
    document.addEventListener("keydown", atajo);
    return () => document.removeEventListener("keydown", atajo);
  }, []);

  return (
    <CabeceraComun
      inicio="/"
      etiquetaInicio="Lanzadera, inicio"
      selector={
        <SelectorAplicaciones
          nombre="Lanzadera"
          clave={null}
          aplicaciones={aplicacionesDelPanel(me)}
        />
      }
      logo={<Icon nombre="grid" />}
      titulo={
        <>
          Lanzadera<small>· Defensa y Seguridad</small>
        </>
      }
      centro={
        <search className="search">
          <form onSubmit={(e) => e.preventDefault()}>
            <label className="sr" htmlFor="busqueda">
              Buscar en todas las aplicaciones
            </label>
            <Icon nombre="search" tam="sm" />
            <input
              id="busqueda"
              ref={buscador}
              type="search"
              placeholder="Buscar en sus aplicaciones…"
              autoComplete="off"
              title="La búsqueda global llegará próximamente"
            />
            <span className="kb" aria-hidden="true">
              /
            </span>
          </form>
        </search>
      }
      acciones={
        <>
          <NavLink className="iconbtn perfil" to="/perfil" title="Mi perfil">
            <Icon nombre="users" />
            <span className="sr">Mi perfil</span>
          </NavLink>
          {bloqueado ? (
            <BotonBloqueado
              icono="catalog"
              nombre="Catálogo de aplicaciones"
              accion="pedir acceso a otras aplicaciones"
            />
          ) : (
            <button
              className="iconbtn"
              type="button"
              disabled
              title="Catálogo de aplicaciones · Próximamente"
            >
              <Icon nombre="catalog" />
              <span className="sr">Catálogo de aplicaciones (próximamente)</span>
            </button>
          )}
          {servicios.tablero && (
            <a className="iconbtn" href="/desarrollo/" title="Mejoras y propuestas">
              <Icon nombre="bulb" />
              <span className="sr">Mejoras y propuestas</span>
            </a>
          )}
          <AyudaDrawer
            articulos={ARTICULOS_LANZADERA}
            rutaActual={pathname}
            rol={rol}
            etiquetaPantalla={etiquetaPantallaLanzadera(pathname)}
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
        </>
      }
      avisos={avisos}
      modoOscuro
      persona={{ nombre: me.usuario.nombre, detalle: me.usuario.cargo }}
      // Viendo o actuando como otra persona no se cambia ninguna contraseña.
      onCambiarContrasena={me.suplantacion ? undefined : () => setCambiando(true)}
      onSalir={() => salir.mutate()}
      saliendo={salir.isPending}
    >
      {cambiando && <CambiarContrasena onCerrar={() => setCambiando(false)} />}
    </CabeceraComun>
  );
}
