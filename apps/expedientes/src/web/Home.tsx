import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import type { Me } from "../shared/auth";
import { TAREAS, type Tareas, type Urgencia } from "../shared/tareas";
import { fetchTareas } from "./api";
import { BusquedaRapida } from "./BusquedaRapida";
import { fechaCorta, fechaLarga } from "./fechas";
import { Icon, type NombreIcono } from "./Icon";
import { Proximos } from "./Proximos";
import { rolDe } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";

const URGENCIA: Record<Urgencia, { clase: string; etiqueta: string; icono: NombreIcono }> = {
  urgente: { clase: "red", etiqueta: "Urgente", icono: "alert" },
  atencion: { clase: "amb", etiqueta: "Atención", icono: "clock" },
  revisar: { clase: "blu", etiqueta: "Revisar", icono: "help" },
  ok: { clase: "grn", etiqueta: "Al día", icono: "check" },
};
const ORDEN: Record<Urgencia, number> = { urgente: 0, atencion: 1, revisar: 2, ok: 3 };

function TarjetaTarea({ tarea }: { tarea: Tareas["tareas"][number] }) {
  const meta = TAREAS.find((t) => t.id === tarea.id);
  if (!meta) return null;
  const u = URGENCIA[tarea.urgencia];
  const primero = tarea.items[0];
  const plural = tarea.recuento === 1 ? "expediente" : "expedientes";
  return (
    <li>
      <Link
        className={`wl ${u.clase}`}
        to={`/bandeja?tarea=${tarea.id}`}
        aria-label={`${tarea.nombre}: ${tarea.recuento} ${plural}, ${u.etiqueta}. Abrir bandeja filtrada`}
      >
        <span className="wt">
          <span className="wi">
            <Icon nombre={meta.icono} />
          </span>
          <span className={`badge b-${u.clase}`}>
            <Icon nombre={u.icono} />
            {u.etiqueta}
          </span>
        </span>
        <span className="wc">
          <span className="num">{tarea.recuento}</span>
          <span className="wn">{tarea.nombre}</span>
        </span>
        <span className="wd">{tarea.descripcion}</span>
        {primero?.fecha && (
          <span className="wx">
            {meta.primero}: <span className="num">{primero.codigo}</span> ·{" "}
            {fechaCorta(primero.fecha)}
          </span>
        )}
        <span className="go">
          Abrir bandeja filtrada <Icon nombre="arrow" tam="sm" />
        </span>
      </Link>
    </li>
  );
}

/** El panel operativo: listas de trabajo, búsqueda rápida y próximos plazos. */
export function Home({ me }: { me: Me }) {
  const consulta = useQuery({
    queryKey: ["tareas", me.usuario.id],
    queryFn: fetchTareas,
    staleTime: 30_000,
  });
  const datos = consulta.data;
  const listas = datos
    ? [...datos.tareas].sort((a, b) => ORDEN[a.urgencia] - ORDEN[b.urgencia])
    : [];
  const total = listas.reduce((s, t) => s + t.recuento, 0);
  const urgentes = listas
    .filter((t) => t.urgencia === "urgente")
    .reduce((s, t) => s + t.recuento, 0);
  const hora = consulta.dataUpdatedAt
    ? new Date(consulta.dataUpdatedAt).toLocaleTimeString("es-ES", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <>
      <div className="ph">
        <div>
          <h1>Panel de Expedientes</h1>
          {datos && (
            <p className="ph-sub">
              {fechaLarga(datos.hoy)} · <b className="num">{total}</b> tareas pendientes,{" "}
              <b className="num">{urgentes}</b> urgentes
            </p>
          )}
        </div>
        {hora && (
          <span className="fresh">
            <span className="pulse" aria-hidden="true" />
            Actualizado {hora}
          </span>
        )}
      </div>
      <BusquedaRapida />
      <div className="grid">
        <div>
          <section aria-labelledby="wl">
            <div className="sect">
              <h2 id="wl">Listas de trabajo</h2>
              <span>Ordenadas por urgencia · abren la bandeja ya filtrada</span>
            </div>
            {consulta.isPending && <p className="hint">Cargando las listas…</p>}
            {consulta.isError && <p className="err">No se han podido cargar las listas.</p>}
            <ul className="wls">
              {listas.map((t) => (
                <TarjetaTarea key={t.id} tarea={t} />
              ))}
            </ul>
            <Pendientes etiqueta="Próximamente en Tareas" lugar="inicio" rol={rolDe(me)} />
          </section>
        </div>
        <aside aria-labelledby="pr">
          <Proximos usuarioId={me.usuario.id} />
        </aside>
      </div>
    </>
  );
}
