import { Lateral } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { Fragment, useEffect } from "react";
import { NavLink, useLocation } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import { bloquesParaRol, type Entrada } from "./secciones";

/** Served by `servicios-comunes` on the same domain, outside `/apgedys/`. */
const CATALOGO = "/desarrollo/catalogo/apgedys";
const TABLERO = "/desarrollo/tareas/apgedys";

/** Focusable so keyboard users can read why an upcoming section is not yet active. */
function Pendiente({ entrada }: { entrada: Entrada }) {
  return (
    <li>
      <button
        className="nv"
        type="button"
        aria-disabled="true"
        title={`${entrada.nombre} · Próximamente`}
      >
        <Icon nombre={entrada.icono} />
        <span className="nm">
          {entrada.nombre}
          <small className="pd">Próximamente</small>
        </span>
      </button>
    </li>
  );
}

const Entradas = ({ entradas }: { entradas: readonly Entrada[] }) =>
  entradas.map((entrada) =>
    entrada.ruta ? (
      <li key={entrada.nombre}>
        <NavLink to={entrada.ruta} title={entrada.nombre}>
          <Icon nombre={entrada.icono} />
          <span className="nm">{entrada.nombre}</span>
        </NavLink>
      </li>
    ) : (
      <Pendiente key={entrada.nombre} entrada={entrada} />
    ),
  );

export function Menu({ me }: { me: Me }) {
  const { pathname } = useLocation();
  const bloques = bloquesParaRol(me.rol);

  // On narrow screens each list scrolls horizontally: keep the active entry in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-center when the active route changes.
  useEffect(() => {
    const abierta = document.querySelector<HTMLElement>(".side a[aria-current]");
    const lista = abierta?.closest("ul");
    if (!abierta || !lista) return;
    lista.scrollLeft =
      abierta.offsetLeft - lista.offsetLeft - (lista.clientWidth - abierta.offsetWidth) / 2;
  }, [pathname]);

  return (
    <Lateral etiqueta="Menú principal de APGEDYS">
      <SeccionLateral etiqueta="Inicio">
        <li>
          <NavLink to="/" end title="Inicio">
            <Icon nombre="home" />
            <span className="nm">Inicio</span>
          </NavLink>
        </li>
      </SeccionLateral>
      {bloques.map((bloque) => (
        <Fragment key={bloque.id}>
          <div className="sep" aria-hidden="true" />
          <SeccionLateral titulo={bloque.titulo} id={bloque.id}>
            <Entradas entradas={bloque.entradas} />
          </SeccionLateral>
        </Fragment>
      ))}
      <div className="sep" aria-hidden="true" />
      <SeccionLateral titulo="Plataforma" id="plataforma">
        <li>
          <a href={CATALOGO} title="Catálogo de funciones">
            <Icon nombre="catalog" />
            <span className="nm">Catálogo de funciones</span>
          </a>
        </li>
        {me.tablero && (
          <li>
            <a href={TABLERO} title="Mejoras y propuestas">
              <Icon nombre="bulb" />
              <span className="nm">Mejoras y propuestas</span>
            </a>
          </li>
        )}
        <li>
          <NavLink to="/ayuda" title="Ayuda">
            <Icon nombre="help" />
            <span className="nm">Ayuda</span>
          </NavLink>
        </li>
      </SeccionLateral>
    </Lateral>
  );
}
