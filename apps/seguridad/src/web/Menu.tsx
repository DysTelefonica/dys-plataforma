import { Lateral } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { useEffect } from "react";
import { Link, NavLink, useLocation } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import { CONSULTA_SEGURIDAD, type Entrada } from "./secciones";

/** Served by `servicios-comunes` on the same domain, outside `/seguridad/`. */
const CATALOGO = "/desarrollo/catalogo/seguridad";
const TABLERO = "/desarrollo/tareas/seguridad";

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

function esEntradaActiva(ruta: string, pathname: string, search: string): boolean {
  const [rutaPath, rutaQuery] = ruta.split("?", 2);
  if (pathname !== rutaPath) return false;
  const paramsActual = new URLSearchParams(search);
  const esAvanzada = paramsActual.get("modo") === "avanzada";
  if (rutaQuery) {
    const paramsRuta = new URLSearchParams(rutaQuery);
    return paramsRuta.get("modo") === "avanzada" && esAvanzada;
  }
  return !esAvanzada;
}

function Entradas({
  entradas,
  pathname,
  search,
}: {
  entradas: readonly Entrada[];
  pathname: string;
  search: string;
}) {
  return entradas.map((entrada) =>
    entrada.ruta ? (
      <li key={entrada.nombre}>
        <Link
          to={entrada.ruta}
          aria-current={esEntradaActiva(entrada.ruta, pathname, search) ? "page" : undefined}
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
  // On narrow screens each list scrolls horizontally: keep the active entry in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-center when the active route changes.
  useEffect(() => {
    const abierta = document.querySelector<HTMLElement>(".side a[aria-current]");
    const lista = abierta?.closest("ul");
    if (!abierta || !lista) return;
    lista.scrollLeft =
      abierta.offsetLeft - lista.offsetLeft - (lista.clientWidth - abierta.offsetWidth) / 2;
  }, [pathname, search]);

  return (
    <Lateral etiqueta="Menú principal de Seguridad">
      <SeccionLateral etiqueta="Inicio">
        <li>
          <NavLink to="/" end>
            <Icon nombre="home" />
            <span className="nm">Inicio</span>
          </NavLink>
        </li>
      </SeccionLateral>
      <div className="sep" aria-hidden="true" />
      <SeccionLateral titulo="Consulta" id="consulta">
        <Entradas entradas={CONSULTA_SEGURIDAD} pathname={pathname} search={search} />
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
