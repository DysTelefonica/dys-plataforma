import { Lateral } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { useEffect } from "react";
import { Link, NavLink, useLocation } from "react-router";
import type { Me } from "../shared/me";
import { ContadorPendientes } from "./ContadorPendientes";
import { Icon } from "./Icon";
import { DESTINOS, rutaDe, rutaDePendiente } from "./pendientes/destinos";
import { type Pendiente, pendientesDe } from "./pendientes/lista";
import { administracionParaRol, type Entrada, esActual, seccionesParaRol } from "./secciones";

/** Served by `servicios-comunes` on the same domain, outside `/condor/`. */
const CATALOGO = "/desarrollo/catalogo/condor";
const TABLERO = "/desarrollo/tareas/condor";

function Entradas({ entradas }: { entradas: readonly Entrada[] }) {
  const { pathname, search } = useLocation();
  return entradas.map((entrada) => (
    <li key={entrada.nombre}>
      <Link
        to={entrada.ruta}
        aria-current={esActual(entrada.ruta, pathname, search) ? "page" : undefined}
      >
        <Icon nombre={entrada.icono} />
        <span className="nm">
          {entrada.nombre}
          {/* The menu never unmounts: with a key, the number is read again on each screen, as the list. */}
          {entrada.contador && <ContadorPendientes key={`${pathname}${search}`} />}
        </span>
      </Link>
    </li>
  ));
}

/** It leads to its painted screen; without one, it does nothing. */
function EntradaPendiente({ clave, nombre }: Pendiente) {
  const { pathname, search } = useLocation();
  const destino = rutaDePendiente(clave);
  const contenido = (
    <>
      <Icon nombre="file" />
      <span className="nm">
        {nombre}
        <small className="pd">Próximamente</small>
      </span>
    </>
  );
  if (!destino) {
    return (
      <button className="nv" type="button" aria-disabled="true" data-pendiente={clave}>
        {contenido}
      </button>
    );
  }
  return (
    <Link
      to={destino}
      state={{ desde: `${pathname}${search}` }}
      data-pendiente={clave}
      aria-current={pathname === rutaDe(DESTINOS[clave]?.pantalla ?? "") ? "page" : undefined}
    >
      {contenido}
    </Link>
  );
}

export function Menu({ me }: { me: Me }) {
  const { pathname, search } = useLocation();
  const secciones = seccionesParaRol(me.rol);
  const administracion = administracionParaRol(me.rol);

  // On narrow screens each list scrolls horizontally: keep the active entry in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-center when the active entry changes.
  useEffect(() => {
    const abierta = document.querySelector<HTMLElement>(".side a[aria-current]");
    const lista = abierta?.closest("ul");
    if (!abierta || !lista) return;
    lista.scrollLeft =
      abierta.offsetLeft - lista.offsetLeft - (lista.clientWidth - abierta.offsetWidth) / 2;
  }, [pathname, search]);

  return (
    <Lateral etiqueta="Menú principal de Condor">
      <SeccionLateral etiqueta="Inicio">
        <li>
          <NavLink to="/" end>
            <Icon nombre="home" />
            <span className="nm">Inicio</span>
          </NavLink>
        </li>
      </SeccionLateral>
      <div className="sep" aria-hidden="true" />
      <SeccionLateral titulo="Gestión" id="gestion">
        <Entradas entradas={secciones} />
        {pendientesDe({ lugar: "menu", rol: me.rol }).map((pendiente) => (
          <li key={pendiente.clave}>
            <EntradaPendiente {...pendiente} />
          </li>
        ))}
      </SeccionLateral>
      {administracion.length > 0 && (
        <>
          <div className="sep" aria-hidden="true" />
          <SeccionLateral titulo="Administración" id="administracion">
            <Entradas entradas={administracion} />
          </SeccionLateral>
        </>
      )}
      <div className="sep" aria-hidden="true" />
      <SeccionLateral etiqueta="Ayuda">
        <li>
          <NavLink to="/ayuda">
            <Icon nombre="help" />
            <span className="nm">Ayuda</span>
          </NavLink>
        </li>
      </SeccionLateral>
      <div className="sep" aria-hidden="true" />
      <SeccionLateral etiqueta="Catálogo y propuestas">
        <li>
          <a href={CATALOGO}>
            <Icon nombre="catalog" />
            <span className="nm">Catálogo de funciones</span>
          </a>
        </li>
        {me.tablero && (
          <li>
            <a href={TABLERO}>
              <Icon nombre="bulb" />
              <span className="nm">Mejoras y propuestas</span>
            </a>
          </li>
        )}
      </SeccionLateral>
    </Lateral>
  );
}
