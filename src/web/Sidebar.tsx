import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import type { Me } from "../shared/auth";
import { fetchTareas } from "./api";
import { Icon, type NombreIcono } from "./Icon";

// El menú principal del legacy tras el splash (Form0BDOpciones). Hitos, modificados, anualidades,
// garantías y órganos son datos de cada expediente (pestañas de la ficha), no secciones del menú.
// El MVP es de solo lectura: lo que escribe o abre otro formulario llegará más adelante.
const PROXIMAMENTE: { nombre: string; icono: NombreIcono; nota: string }[] = [
  { nombre: "Alta AM/Lote/Exp", icono: "edit", nota: "Próximamente · MVP de solo lectura" },
  { nombre: "Entidades", icono: "org", nota: "Próximamente" },
  { nombre: "Gestión batch E2E", icono: "batch", nota: "Próximamente · MVP de solo lectura" },
  { nombre: "Abrir como técnico", icono: "shield", nota: "Próximamente" },
];

/** Barra lateral: el menú principal del legacy. Tareas abre el panel; la búsqueda, el árbol de expedientes. */
export function Sidebar({ me }: { me: Me }) {
  const { pathname } = useLocation();
  const tareas = useQuery({
    queryKey: ["tareas", me.usuario.id],
    queryFn: fetchTareas,
    staleTime: 30_000,
  });
  const total = tareas.data?.tareas.reduce((suma, t) => suma + t.recuento, 0);
  const enTareas = pathname === "/" || pathname === "/bandeja";
  const enCuestionario = pathname === "/catalogo";
  const enResultados = pathname === "/catalogo/resultados";
  const enBusqueda = pathname === "/expedientes" || pathname.startsWith("/expedientes/");

  return (
    <nav className="side" aria-label="Menú principal de Expedientes">
      <ul>
        <li>
          <Link className="sl" to="/" aria-current={enTareas ? "page" : undefined}>
            <Icon nombre="inbox" />
            <span>Tareas</span>
            {total !== undefined && total > 0 && (
              <span className="nb num">
                {total}
                <span className="sr"> tareas pendientes</span>
              </span>
            )}
          </Link>
        </li>
      </ul>
      <p className="eyebrow sd-tit">Expedientes</p>
      <ul>
        <li>
          <Link className="sl" to="/expedientes" aria-current={enBusqueda ? "page" : undefined}>
            <Icon nombre="search" />
            <span>Búsqueda de expedientes</span>
          </Link>
        </li>
        {PROXIMAMENTE.map(({ nombre, icono, nota }) => (
          <li key={nombre}>
            <span className="sl off" aria-disabled="true">
              <Icon nombre={icono} />
              <span className="sl-t">
                {nombre}
                <small>{nota}</small>
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="eyebrow sd-tit">Migración</p>
      <ul>
        <li>
          <Link className="sl" to="/catalogo" aria-current={enCuestionario ? "page" : undefined}>
            <Icon nombre="file" />
            <span>Catálogo de funciones</span>
          </Link>
        </li>
        {me.esAdmin && (
          <li>
            <Link
              className="sl"
              to="/catalogo/resultados"
              aria-current={enResultados ? "page" : undefined}
            >
              <Icon nombre="flag" />
              <span>Resultados del catálogo</span>
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}
