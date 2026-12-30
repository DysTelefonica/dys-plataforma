import { Lateral } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { useEffect } from "react";
import { NavLink, useLocation } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import { type Entrada, type ModuloHps, SECCIONES_HPS, SECCIONES_SOLICITUDES } from "./secciones";

/** Served by `servicios-comunes` on the same domain, outside `/hps/`. */
const CATALOGO = "/desarrollo/catalogo/hps";
const TABLERO = "/desarrollo/tareas/hps";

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

const Entradas = ({ entradas }: { entradas: readonly Entrada[] }) =>
  entradas.map((entrada) =>
    entrada.ruta ? (
      <li key={entrada.nombre}>
        <NavLink to={entrada.ruta}>
          <Icon nombre={entrada.icono} />
          <span className="nm">{entrada.nombre}</span>
        </NavLink>
      </li>
    ) : (
      <Pendiente key={entrada.nombre} entrada={entrada} />
    ),
  );

export function Menu({
  me,
  modulo,
  onCambiarModulo,
}: {
  me: Me;
  modulo: ModuloHps;
  onCambiarModulo: (modulo: ModuloHps) => void;
}) {
  const { pathname } = useLocation();
  // On narrow screens each list scrolls horizontally: keep the active entry in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-center when the active route changes.
  useEffect(() => {
    const abierta = document.querySelector<HTMLElement>(".side a[aria-current]");
    const lista = abierta?.closest("ul");
    if (!abierta || !lista) return;
    lista.scrollLeft =
      abierta.offsetLeft - lista.offsetLeft - (lista.clientWidth - abierta.offsetWidth) / 2;
  }, [pathname]);

  const entradas = modulo === "hps" ? SECCIONES_HPS : SECCIONES_SOLICITUDES;
  const tituloModulo =
    modulo === "hps" ? "Personal y habilitaciones" : "Tramitación de solicitudes";
  const idModulo = modulo === "hps" ? "modulo-hps" : "modulo-solicitudes";

  return (
    <Lateral etiqueta="Menú principal de HPS">
      <div className="mod-switch" role="tablist" aria-label="Área de trabajo de HPS">
        <button
          className="mod-btn"
          type="button"
          role="tab"
          aria-selected={modulo === "hps"}
          onClick={() => onCambiarModulo("hps")}
        >
          HPS
        </button>
        <button
          className="mod-btn"
          type="button"
          role="tab"
          aria-selected={modulo === "solicitudes"}
          onClick={() => onCambiarModulo("solicitudes")}
        >
          Solicitudes
        </button>
      </div>

      <SeccionLateral etiqueta="Inicio">
        <li>
          <NavLink to="/" end>
            <Icon nombre="home" />
            <span className="nm">Inicio</span>
          </NavLink>
        </li>
      </SeccionLateral>

      <div className="sep" aria-hidden="true" />
      <SeccionLateral titulo={tituloModulo} id={idModulo}>
        <Entradas entradas={entradas} />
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
