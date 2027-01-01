import { Lateral } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { useEffect } from "react";
import { Link, NavLink, useLocation } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import { type Entrada, esActual, seccionesParaRol } from "./secciones";

/** Served by `servicios-comunes` on the same domain, outside `/condor/`. */
const CATALOGO = "/desarrollo/catalogo/condor";
const TABLERO = "/desarrollo/tareas/condor";

/** Focusable so keyboard users can read why an upcoming section is not yet active. */
function Pendiente({ entrada }: { entrada: Entrada }) {
  return (
    <li>
      <button className="nv" type="button" aria-disabled="true">
        <Icon nombre={entrada.icono} />
        <span className="nm">
          {entrada.nombre}
          <small className="pd">Próximamente</small>
        </span>
      </button>
    </li>
  );
}

function Entradas({ entradas }: { entradas: readonly Entrada[] }) {
  const { pathname, search } = useLocation();
  return entradas.map((entrada) =>
    entrada.ruta ? (
      <li key={entrada.nombre}>
        <Link
          to={entrada.ruta}
          aria-current={esActual(entrada.ruta, pathname, search) ? "page" : undefined}
        >
          <Icon nombre={entrada.icono} />
          <span className="nm">{entrada.nombre}</span>
        </Link>
      </li>
    ) : (
      <Pendiente key={entrada.nombre} entrada={entrada} />
    ),
  );
}

export function Menu({ me }: { me: Me }) {
  const { pathname, search } = useLocation();
  const secciones = seccionesParaRol(me.rol);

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
      </SeccionLateral>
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
