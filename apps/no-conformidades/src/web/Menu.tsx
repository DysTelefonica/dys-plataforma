import { Lateral } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { useQuery } from "@tanstack/react-query";
import { NavLink } from "react-router";
import type { Me } from "../shared/me";
import type { Contador } from "../shared/seguimiento";
import { fetchContador } from "./api";
import { Icon, type NombreIcono } from "./Icon";

/** Los sirve `servicios-comunes`, en el mismo dominio y fuera de `/nc/`. */
const CATALOGO = "/desarrollo/catalogo/nc";
const TABLERO = "/desarrollo/tareas/nc";

type Entrada = {
  nombre: string;
  icono: NombreIcono;
  /** El menú de técnicos del Access no la tiene. */
  restringida?: true;
  /** Solo las que ya están construidas. */
  ruta?: string;
  /** Cuál de los dos contadores lleva. */
  contador?: keyof Contador;
};

// Los menús del Access.
const PROYECTOS: Entrada[] = [
  { nombre: "Buscar no conformidad", icono: "search", ruta: "/proyecto" },
  { nombre: "Nueva no conformidad", icono: "plus", restringida: true },
  { nombre: "Seguimiento", icono: "batch", ruta: "/seguimiento", contador: "proyecto" },
  { nombre: "Tipos", icono: "layers", restringida: true },
  { nombre: "Informe indicador", icono: "file", restringida: true },
];
const AUDITORIAS: Entrada[] = [
  { nombre: "Buscar auditorías", icono: "search", ruta: "/auditorias" },
  { nombre: "Buscar NC auditorías", icono: "search", ruta: "/nc-auditoria" },
  {
    nombre: "Seguimiento",
    icono: "batch",
    ruta: "/seguimiento-auditorias",
    contador: "auditoria",
  },
  { nombre: "Nueva auditoría", icono: "plus" },
  { nombre: "Nueva NC de auditoría", icono: "plus" },
];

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
    e.ruta ? (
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
        <Pendiente entrada={{ nombre: "Ayuda", icono: "help" }} tecnico={tecnico} />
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
