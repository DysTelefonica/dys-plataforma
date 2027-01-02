import { Lateral } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { Fragment, useEffect } from "react";
import { NavLink, useLocation } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import { seccionesPara } from "./pendientes/lista";

/** Served by `servicios-comunes` on the same domain, outside `/apgedys/`. */
const CATALOGO = "/desarrollo/catalogo/apgedys";
const TABLERO = "/desarrollo/tareas/apgedys";

const BLOQUES = [
  ["trabajo", "Trabajo"],
  ["datos", "Consulta y datos"],
] as const;

export function Menu({
  me,
  plegado,
  onAlternarPlegado,
}: {
  me: Me;
  plegado: boolean;
  onAlternarPlegado: () => void;
}) {
  const { pathname } = useLocation();
  const secciones = seccionesPara(me.rol);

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
    <Lateral etiqueta="Menú principal de AGEDYS">
      <div className="side-head">
        <span className="eyebrow">Menú</span>
        <button
          className="plegar"
          type="button"
          aria-expanded={!plegado}
          aria-label={plegado ? "Desplegar el lateral" : "Plegar el lateral"}
          title={plegado ? "Desplegar lateral" : "Plegar lateral"}
          onClick={onAlternarPlegado}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
      </div>
      <SeccionLateral etiqueta="Inicio">
        <li>
          <NavLink to="/" end title="Inicio">
            <Icon nombre="home" />
            <span className="nm">Inicio</span>
          </NavLink>
        </li>
      </SeccionLateral>
      {BLOQUES.map(([id, titulo]) => (
        <Fragment key={id}>
          <div className="sep" aria-hidden="true" />
          <SeccionLateral titulo={titulo} id={id}>
            {secciones
              .filter((seccion) => seccion.bloque === id)
              .map((seccion) => (
                <li key={seccion.ruta}>
                  <NavLink to={seccion.ruta} title={seccion.titulo}>
                    <Icon nombre={seccion.icono} />
                    <span className="nm">{seccion.titulo}</span>
                  </NavLink>
                </li>
              ))}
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
