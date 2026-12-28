import { Lateral } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { NavLink, useLocation } from "react-router";
import type { Me } from "../shared/me";
import type { Contador } from "../shared/seguimiento";
import { fetchContador } from "./api";
import { Icon } from "./Icon";
import { AUDITORIAS, type Entrada, PROYECTOS } from "./secciones";

/** Los sirve `servicios-comunes`, en el mismo dominio y fuera de `/nc/`. */
const CATALOGO = "/desarrollo/catalogo/nc";
const TABLERO = "/desarrollo/tareas/nc";

/** Se puede enfocar, para leer con el teclado por qué no está disponible. */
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

/** Lo pendiente: lo propio y el total, que para un administrador es lo mismo. Si no llega, no sale. */
function Cuenta({ de }: { de: keyof Contador }) {
  const { data } = useQuery({
    queryKey: ["contador"],
    queryFn: ({ signal }) => fetchContador(signal),
  });
  if (!data) return null;
  const { propios, total } = data[de];
  return (
    <span className="cnt" role="img" aria-label={`${propios} pendientes suyos de ${total}`}>
      {propios} / {total}
    </span>
  );
}

const Entradas = ({ entradas, rol }: { entradas: Entrada[]; rol: Me["rol"] }) =>
  entradas.map((e) =>
    e.ruta && !(e.restringida && rol === "tecnico") ? (
      <li key={e.nombre}>
        <NavLink to={e.ruta}>
          <Icon nombre={e.icono} />
          <span className="nm">{e.nombre}</span>
          {e.contador && rol !== "tecnico" && <Cuenta de={e.contador} />}
        </NavLink>
      </li>
    ) : (
      <Pendiente key={e.nombre} entrada={e} tecnico={rol === "tecnico"} />
    ),
  );

export function Menu({ me }: { me: Me }) {
  const tecnico = me.rol === "tecnico";
  const { pathname } = useLocation();
  // En estrecho cada lista se desplaza a lo ancho: la entrada abierta se deja a la vista, sin mover la página.
  // biome-ignore lint/correctness/useExhaustiveDependencies: hay que repetirlo al cambiar de pantalla.
  useEffect(() => {
    const abierta = document.querySelector<HTMLElement>(".side a[aria-current]");
    const lista = abierta?.closest("ul");
    if (!abierta || !lista) return;
    lista.scrollLeft =
      abierta.offsetLeft - lista.offsetLeft - (lista.clientWidth - abierta.offsetWidth) / 2;
  }, [pathname]);
  return (
    <Lateral etiqueta="Menú principal de No Conformidades">
      <SeccionLateral etiqueta="Inicio">
        <li>
          <NavLink to="/" end>
            <Icon nombre="home" />
            <span className="nm">Inicio</span>
          </NavLink>
        </li>
      </SeccionLateral>
      <div className="sep" aria-hidden="true" />
      <SeccionLateral titulo="Proyectos" id="proyectos">
        <Entradas entradas={PROYECTOS} rol={me.rol} />
      </SeccionLateral>
      {!tecnico && (
        <SeccionLateral titulo="Auditorías" claseTitulo="grp" id="auditorias">
          <Entradas entradas={AUDITORIAS} rol={me.rol} />
        </SeccionLateral>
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
