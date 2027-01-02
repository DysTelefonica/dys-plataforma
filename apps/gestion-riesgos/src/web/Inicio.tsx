import { consultarDespliegueCompartido } from "@dys/ui/despliegue";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { Me } from "../shared/me";
import type { TareasResumen } from "../shared/tareas";
import { fetchTareasResumen, fetchUltimoProyecto } from "./api";
import { Icon } from "./Icon";
import {
  ACTIVIDAD_INMEDIATA,
  type Entrada,
  GESTIONES_SEGUIMIENTO,
  GOBIERNO_REFERENCIA,
} from "./secciones";

function EstadoTareas({ resumen }: { resumen: TareasResumen }) {
  if (resumen.total === 0) {
    return (
      <span className="tarjeta-estado">
        <span className="gr-badge ok">Al día</span>
      </span>
    );
  }
  const etiquetaTotal = resumen.total === 1 ? "1 pendiente" : `${resumen.total} pendientes`;
  return (
    <span className="tarjeta-estado">
      <span className={`gr-badge ${resumen.urgentes > 0 ? "err" : "warn"}`}>{etiquetaTotal}</span>
      {resumen.urgentes > 0 && (
        <span className="gr-badge err">
          {resumen.urgentes === 1 ? "1 urgente" : `${resumen.urgentes} urgentes`}
        </span>
      )}
    </span>
  );
}

function Tarjeta({
  entrada: e,
  resumenTareas,
  ultimoProyecto,
}: {
  entrada: Entrada;
  resumenTareas?: TareasResumen;
  ultimoProyecto?: string | null;
}) {
  const contenido = (
    <>
      <span className="recuadro">
        <Icon nombre={e.icono} />
      </span>
      <span className="tx">
        <b>{e.nombre}</b>
        <span className="sub">{e.descripcion}</span>
        {e.ruta === "/tareas" && resumenTareas && <EstadoTareas resumen={resumenTareas} />}
        {e.ruta === "/ultimo-proyecto" && ultimoProyecto && (
          <span className="tarjeta-estado">{ultimoProyecto}</span>
        )}
        {(!e.ruta || e.proximamente) && <small>Próximamente</small>}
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
  resumenTareas,
  ultimoProyecto,
}: {
  me: Me;
  id: string;
  titulo: string;
  entradas: readonly Entrada[];
  resumenTareas?: TareasResumen;
  ultimoProyecto?: string | null;
}) {
  const visibles = entradas.filter((e) => me.rol !== "tecnico" || !e.restringida);
  if (visibles.length === 0) return null;
  return (
    <section className="area" aria-labelledby={`area-${id}`}>
      <h2 id={`area-${id}`}>{titulo}</h2>
      <ul className="tarjetas">
        {visibles.map((e) => (
          <li key={e.nombre} className={e.destacada ? "doble" : undefined}>
            <Tarjeta entrada={e} resumenTareas={resumenTareas} ultimoProyecto={ultimoProyecto} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Entry screen (Direction A): grouped card grid by operational area. */
export function Inicio({ me }: { me: Me }) {
  const { key, pathname } = useLocation();
  const navigate = useNavigate();
  const { data: resumenTareas } = useQuery({
    queryKey: ["tareas-resumen", me.rol],
    queryFn: ({ signal }) => fetchTareasResumen(signal),
    retry: false,
  });
  // Entering with pending tasks opens them on top of the menu, as the legacy does. Only the first
  // page of a visit has the "default" key; replacing it keeps "back" and "reload" on this screen.
  const entrada = key === "default" && pathname === "/";
  const hayTareas = resumenTareas && resumenTareas.total > 0;
  useEffect(() => {
    if (!entrada || !hayTareas) return;
    navigate("/", { replace: true });
    navigate("/tareas");
  }, [entrada, hayTareas, navigate]);

  const { data: ultimo } = useQuery({
    queryKey: ["ultimo-proyecto"],
    queryFn: ({ signal }) => fetchUltimoProyecto(signal),
    retry: false,
  });
  // Shared with the header: a single request to the health endpoint.
  const { data: version } = useQuery({
    queryKey: ["version"],
    queryFn: () => consultarDespliegueCompartido(),
  });

  return (
    <>
      <h1>Inicio</h1>
      <Area
        me={me}
        id="actividad"
        titulo="Actividad inmediata"
        entradas={ACTIVIDAD_INMEDIATA}
        resumenTareas={resumenTareas}
        ultimoProyecto={ultimo?.nombreProyecto ?? ultimo?.proyecto}
      />
      <Area
        me={me}
        id="gestiones"
        titulo="Gestiones y seguimiento"
        entradas={GESTIONES_SEGUIMIENTO}
      />
      {me.rol !== "tecnico" && (
        <Area me={me} id="gobierno" titulo="Gobierno y referencia" entradas={GOBIERNO_REFERENCIA} />
      )}
      {version && (
        <p className="sub">
          Versión: {version.commit ? `${version.commit} · ${version.corto}` : version.corto}
        </p>
      )}
    </>
  );
}
