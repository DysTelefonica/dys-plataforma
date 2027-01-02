import { consultarTablero } from "@dys/ui/servicios-comunes";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import type { Me } from "../shared/auth";
import { esTramitador } from "../shared/perfil";
import { fetchTareas } from "./api";
import { Icon, type NombreIcono } from "./Icon";
import { rolDe } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";

// El menú principal del legacy tras el splash (Form0BDOpciones). Hitos, modificados, anualidades,
// garantías y órganos son datos de cada expediente (pestañas de la ficha), no secciones del menú.
// El MVP es de solo lectura: lo que escribe o abre otro formulario llegará más adelante.
// Las entradas van en el orden del legacy; las que tienen `ruta` ya existen en la web.
const MENU: {
  nombre: string;
  icono: NombreIcono;
  nota?: string;
  ruta?: string;
  tramitador?: true;
  /** Escribe datos: además, fuera de «Ver como». */
  escribe?: true;
}[] = [
  {
    nombre: "Alta AM/Lote/Exp",
    icono: "edit",
    ruta: "/expedientes/nuevo",
    tramitador: true,
    escribe: true,
  },
  // Como en el legacy, el gestor de entidades solo se habilita con EsAdministrador (el tramitador).
  { nombre: "Entidades", icono: "org", ruta: "/entidades", tramitador: true },
  // El Gestor E2E del legacy (`Form_FormE2EGestionEnlaces`, `EsAdministrador`): en «Ver como» se ve, sin acciones.
  { nombre: "Gestor E2E", icono: "batch", ruta: "/e2e", tramitador: true },
  // La Búsqueda Simplificada del menú técnico del legacy (`FormExpedientesGestionTecnica`): solo lectura, para cualquier perfil.
  { nombre: "Abrir como técnico", icono: "shield", ruta: "/expedientes/tecnico" },
];

/** Dirección fija del tablero de Expedientes, que es de los servicios comunes: fuera de esta aplicación. */
const TABLERO = "/desarrollo/tareas/expedientes";

/** Barra lateral: el menú principal del legacy. Tareas abre el panel; la búsqueda, el árbol de expedientes. */
export function Sidebar({ me }: { me: Me }) {
  const { pathname } = useLocation();
  const tareas = useQuery({
    queryKey: ["tareas", me.usuario.id],
    queryFn: fetchTareas,
    staleTime: 30_000,
  });
  // Una vez por persona vista. Solo detrás de la puerta: sin ella no hay servicios comunes.
  const { data: tablero = false } = useQuery({
    queryKey: ["tablero", me.usuario.id],
    queryFn: () => consultarTablero("expedientes"),
    enabled: me.porLanzadera,
    retry: false,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const total = tareas.data?.tareas.reduce((suma, t) => suma + t.recuento, 0);
  const enTareas = pathname === "/" || pathname === "/bandeja";
  const enCuestionario = pathname === "/catalogo";
  const enResultados = pathname === "/catalogo/resultados";
  const enAyuda = pathname === "/ayuda";
  const enBusqueda =
    pathname === "/expedientes" ||
    (pathname.startsWith("/expedientes/") &&
      pathname !== "/expedientes/nuevo" &&
      pathname !== "/expedientes/tecnico");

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
        {MENU.map(({ nombre, icono, nota, ruta, tramitador, escribe }) => {
          const verComo = escribe && me.suplantacion?.modo === "ver";
          const permitida = (!tramitador || esTramitador(me.perfil)) && !verComo;
          return (
            <li key={nombre}>
              {ruta && permitida ? (
                <Link
                  className="sl"
                  to={ruta}
                  aria-current={
                    pathname === ruta || pathname.startsWith(`${ruta}/`) ? "page" : undefined
                  }
                >
                  <Icon nombre={icono} />
                  <span>{nombre}</span>
                </Link>
              ) : (
                <span className="sl off" aria-disabled="true">
                  <Icon nombre={icono} />
                  <span className="sl-t">
                    {nombre}
                    <small>
                      {permitida
                        ? nota
                        : verComo
                          ? "No disponible en «Ver como»"
                          : "Solo personas tramitadoras"}
                    </small>
                  </span>
                </span>
              )}
            </li>
          );
        })}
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
        {tablero && (
          <li>
            <a className="sl" href={TABLERO}>
              <Icon nombre="bulb" />
              <span>Mejoras y propuestas</span>
            </a>
          </li>
        )}
      </ul>
      <p className="eyebrow sd-tit">Ayuda</p>
      <ul>
        <li>
          <Link className="sl" to="/ayuda" aria-current={enAyuda ? "page" : undefined}>
            <Icon nombre="help" />
            <span>Ayuda</span>
          </Link>
        </li>
      </ul>
      <Pendientes etiqueta="Próximamente en el menú" lugar="menu" rol={rolDe(me)} />
    </nav>
  );
}
