import { Lateral } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { NavLink, useLocation } from "react-router";
import type { Me } from "../shared/me";
import type { TareasResumen } from "../shared/tareas";
import { fetchTareasResumen } from "./api";
import { Icon } from "./Icon";
import { Pendientes } from "./pendientes/Pendientes";
import { type Entrada, RIESGOS_MENU } from "./secciones";

/** Served by `servicios-comunes` on the same origin, outside `/riesgos/`. */
const CATALOGO = "/desarrollo/catalogo/riesgos";
const TABLERO = "/desarrollo/tareas/riesgos";

/** Focusable placeholder so keyboard users can read why an option is unavailable. */
function Pendiente({ entrada, tecnico }: { entrada: Entrada; tecnico: boolean }) {
  const vetada = tecnico && entrada.restringida;
  return (
    <li>
      <button className="nv" type="button" aria-disabled="true">
        <Icon nombre={entrada.icono} />
        <span className="nm">
          {entrada.nombre}
          {vetada ? (
            <small>Solo Calidad y administradores</small>
          ) : (
            <small className="pd">Próximamente</small>
          )}
        </span>
      </button>
    </li>
  );
}

const Entradas = ({
  entradas,
  rol,
  resumenTareas,
}: {
  entradas: readonly Entrada[];
  rol: Me["rol"];
  resumenTareas?: TareasResumen;
}) =>
  entradas.map((e) =>
    e.ruta && !(e.restringida && rol === "tecnico") ? (
      <li key={e.nombre}>
        <NavLink to={e.ruta}>
          <Icon nombre={e.icono} />
          <span className="nm">
            {e.nombre}
            {e.proximamente && <small className="pd">Próximamente</small>}
          </span>
          {e.ruta === "/tareas" && resumenTareas && resumenTareas.total > 0 && (
            <span
              className={`menu-badge${resumenTareas.urgentes > 0 ? " urgente" : ""}`}
              title={`${resumenTareas.total} tareas pendientes`}
            >
              {resumenTareas.total}
            </span>
          )}
        </NavLink>
      </li>
    ) : (
      <Pendiente key={e.nombre} entrada={e} tecnico={rol === "tecnico"} />
    ),
  );

export function Menu({ me }: { me: Me }) {
  const { pathname } = useLocation();
  const { data: resumenTareas } = useQuery({
    queryKey: ["tareas-resumen", me.rol],
    queryFn: ({ signal }) => fetchTareasResumen(signal),
    retry: false,
  });

  // On narrow viewports each list scrolls horizontally: keep the active item visible.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run on route changes.
  useEffect(() => {
    const abierta = document.querySelector<HTMLElement>(".side a[aria-current]");
    const lista = abierta?.closest("ul");
    if (!abierta || !lista) return;
    lista.scrollLeft =
      abierta.offsetLeft - lista.offsetLeft - (lista.clientWidth - abierta.offsetWidth) / 2;
  }, [pathname]);

  return (
    <Lateral etiqueta="Menú principal de Gestión de Riesgos">
      <SeccionLateral etiqueta="Inicio">
        <li>
          <NavLink to="/" end>
            <Icon nombre="home" />
            <span className="nm">Inicio</span>
          </NavLink>
        </li>
      </SeccionLateral>
      <div className="sep" aria-hidden="true" />
      <SeccionLateral titulo="Riesgos" id="riesgos">
        <Entradas entradas={RIESGOS_MENU} rol={me.rol} resumenTareas={resumenTareas} />
        <li>
          <Pendientes etiqueta="Pendiente en el menú" lugar="menu" rol={me.rol} />
        </li>
      </SeccionLateral>
      <div className="sep" aria-hidden="true" />
      <SeccionLateral titulo="Plataforma" claseTitulo="grp" id="plataforma">
        <li>
          <NavLink to="/ayuda">
            <Icon nombre="help" />
            <span className="nm">Ayuda</span>
          </NavLink>
        </li>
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
