import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import type { Me } from "../shared/me";
import { type Ambito, PENDIENTES } from "../shared/seguimiento";
import { fetchContador, fetchInicialSeguimiento, fetchSeguimiento } from "./api";
import { diasDesde } from "./definir-busqueda";
import { Icon } from "./Icon";
import { Pendientes } from "./pendientes/Pendientes";
import { AUDITORIAS, type Entrada, PROYECTOS } from "./secciones";

const n = (x: number) => x.toLocaleString("es-ES");

/** Lo pendiente con los filtros con los que empieza Seguimiento, y la tarea más atrasada: la primera de la lista. */
async function leerPendiente(ambito: Ambito, signal: AbortSignal) {
  const inicial = await fetchInicialSeguimiento(ambito, signal);
  const peticion = new URLSearchParams({
    ...Object.fromEntries(Object.entries(inicial).map(([clave, valor]) => [clave, String(valor)])),
    estado: PENDIENTES,
    size: "1",
  });
  const [tareas, revision] = await Promise.all([
    fetchSeguimiento.tareas(ambito, peticion, signal),
    fetchSeguimiento.revision(ambito, peticion, signal),
  ]);
  return {
    tareas: tareas.total,
    revision: revision.total,
    masAtrasada: tareas.items[0]?.prevista ?? null,
    /** Con filtro, lo contado es suyo; sin él, de todo el equipo. */
    suyo: peticion.size > 2,
  };
}

function atraso(prevista: string | null): string {
  if (!prevista) return "";
  const dias = diasDesde(prevista);
  if (dias === 0) return "La tarea más atrasada vence hoy.";
  return `La tarea más atrasada venció hace ${n(dias)} ${dias === 1 ? "día" : "días"}.`;
}

function TarjetaSeguimiento({ me, entrada, ambito }: { me: Me; entrada: Entrada; ambito: Ambito }) {
  const { data } = useQuery({
    queryKey: ["inicio", ambito],
    queryFn: ({ signal }) => leerPendiente(ambito, signal),
  });
  const { data: contador } = useQuery({
    queryKey: ["contador"],
    queryFn: ({ signal }) => fetchContador(signal),
    enabled: me.rol !== "tecnico",
  });
  const cuenta = contador?.[ambito];
  const total = data ? data.tareas + data.revision : 0;
  const suya = (uno: string, varios: string, x: number) =>
    data?.suyo ? ` ${x === 1 ? uno : varios}` : "";

  // Mientras no llega, o si no llega, solo dice qué es.
  let texto = "Tareas y no conformidades pendientes";
  if (data && total === 0) texto = "No tiene nada pendiente.";
  else if (data) {
    const cuantos = data.suyo
      ? cuenta && `Tiene ${n(cuenta.propios)} de los ${n(cuenta.total)} pendientes.`
      : `Hay ${n(total)} ${total === 1 ? "pendiente" : "pendientes"}.`;
    texto = [cuantos, atraso(data.masAtrasada)].filter(Boolean).join(" ") || texto;
  }

  return (
    <Link
      className={data && total > 0 ? "tarjeta con-pendiente" : "tarjeta"}
      to={entrada.ruta ?? "/"}
    >
      <span className="recuadro">
        <Icon nombre={entrada.icono} />
      </span>
      <span className="tx">
        <b>{entrada.nombre}</b>
        <span className="sub">{texto}</span>
      </span>
      {data && total > 0 && (
        <span className="cuantos">
          {data.tareas > 0 && (
            <span className="rojo">
              <b>{n(data.tareas)}</b> {data.tareas === 1 ? "tarea" : "tareas"}
              {suya("suya", "suyas", data.tareas)} por replanificar
            </span>
          )}
          {data.revision > 0 && (
            <span>
              <b>{n(data.revision)}</b>{" "}
              {data.revision === 1 ? "no conformidad" : "no conformidades"}
              {suya("suya", "suyas", data.revision)} por revisar
            </span>
          )}
        </span>
      )}
    </Link>
  );
}

function Tarjeta({ entrada: e }: { entrada: Entrada }) {
  const contenido = (
    <>
      <span className="recuadro">
        <Icon nombre={e.icono} />
      </span>
      <span className="tx">
        <b>{e.nombre}</b>
        {e.ruta ? <span className="sub">{e.descripcion}</span> : <small>Próximamente</small>}
      </span>
    </>
  );
  return e.ruta ? (
    <Link className="tarjeta" to={e.ruta}>
      {contenido}
    </Link>
  ) : (
    <button type="button" className="tarjeta" aria-disabled="true">
      {contenido}
    </button>
  );
}

function Area({
  me,
  id,
  titulo,
  entradas,
}: {
  me: Me;
  id: Ambito;
  titulo: string;
  entradas: Entrada[];
}) {
  // Seguimiento va primero y ocupa el doble. A un técnico no se le enseña lo que no puede usar.
  const visibles = entradas.filter((e) => me.rol !== "tecnico" || !e.restringida);
  return (
    <section className="area" aria-labelledby={`area-${id}`}>
      <h2 id={`area-${id}`}>{titulo}</h2>
      <ul className="tarjetas">
        {visibles
          .filter((e) => e.contador)
          .map((e) => (
            <li key={e.nombre} className="doble">
              <TarjetaSeguimiento me={me} entrada={e} ambito={id} />
            </li>
          ))}
        {visibles
          .filter((e) => !e.contador)
          .map((e) => (
            <li key={e.nombre}>
              <Tarjeta entrada={e} />
            </li>
          ))}
      </ul>
    </section>
  );
}

/** La página de inicio: las dos áreas, con una tarjeta por opción. */
export function Inicio({ me }: { me: Me }) {
  return (
    <>
      <h1>Inicio</h1>
      <Area me={me} id="proyecto" titulo="No conformidades de proyecto" entradas={PROYECTOS} />
      {me.rol !== "tecnico" && (
        <Area me={me} id="auditoria" titulo="Auditorías" entradas={AUDITORIAS} />
      )}
      <Pendientes etiqueta="Otras acciones del inicio" lugar="inicio" rol={me.rol} />
    </>
  );
}
