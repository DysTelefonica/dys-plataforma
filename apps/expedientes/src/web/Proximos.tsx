import { useQuery } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import { Link } from "react-router";
import type { Proximos as ProximosDatos } from "../shared/tareas";
import { fetchProximos } from "./api";
import { diaSemana, diasEntre, fechaCorta, mesCorto, numeroDia } from "./fechas";
import { Icon, type NombreIcono } from "./Icon";

type Evento = ProximosDatos["eventos"][number];

const TIPOS: Record<Evento["tipo"], { etiqueta: string; icono: NombreIcono }> = {
  hito: { etiqueta: "Hito", icono: "flag" },
  fin_contrato: { etiqueta: "Fin de contrato", icono: "truck" },
  fin_garantia: { etiqueta: "Garantía", icono: "shield" },
};

/** Color por cercanía: la semana en curso es roja, las dos siguientes ámbar y el resto azul. */
const tono = (dias: number) => (dias < 7 ? "red" : dias < 21 ? "amb" : "blu");

const GRUPOS = [
  { titulo: "Esta semana", hasta: 7 },
  { titulo: "Próximas dos semanas", hasta: 21 },
  { titulo: "Más adelante", hasta: Number.POSITIVE_INFINITY },
];

function cuando(dias: number) {
  if (dias === 0) return "Hoy";
  if (dias === 1) return "Mañana";
  return `En ${dias} días`;
}

export function Proximos({ usuarioId }: { usuarioId: string }) {
  const consulta = useQuery({
    queryKey: ["proximos", usuarioId],
    queryFn: fetchProximos,
    staleTime: 30_000,
  });

  if (consulta.isPending) return <p className="hint">Cargando próximos plazos…</p>;
  if (consulta.isError) return <p className="err">No se han podido cargar los próximos plazos.</p>;
  const { desde, hasta, eventos } = consulta.data;
  const dias = (e: Evento) => diasEntre(desde, e.fecha);

  const porDia = Array.from({ length: 30 }, (_, i) => ({
    i,
    n: eventos.filter((e) => dias(e) === i).length,
  }));
  const maximo = Math.max(1, ...porDia.map((d) => d.n));

  return (
    <>
      <div className="sect">
        <h2 id="pr">Próximos 30 días</h2>
        <span>
          {fechaCorta(desde)} – {fechaCorta(hasta)} · hitos, fines de contrato y garantías
        </span>
      </div>
      <div className="card tlc">
        <div className="strip" aria-hidden="true">
          {porDia.map(({ i, n }) => (
            <span
              key={i}
              className={`cell ${n ? tono(i) : ""} ${i === 0 ? "today" : ""}`}
              style={{ "--h": `${n ? 34 + (66 * n) / maximo : 8}%` } as CSSProperties}
              title={`${n} ${n === 1 ? "evento" : "eventos"}`}
            />
          ))}
        </div>
        <div className="axis" aria-hidden="true">
          <span>{fechaCorta(desde)}</span>
          <span>+7</span>
          <span>+14</span>
          <span>+21</span>
          <span>{fechaCorta(hasta)}</span>
        </div>
        {eventos.length === 0 && (
          <p className="empty">
            <b>Nada en los próximos 30 días</b>
            No hay hitos, fines de contrato ni garantías por vencer.
          </p>
        )}
        {GRUPOS.map((g, k) => {
          const inicio = k === 0 ? 0 : (GRUPOS[k - 1]?.hasta ?? 0);
          const lista = eventos.filter((e) => dias(e) >= inicio && dias(e) < g.hasta);
          if (lista.length === 0) return null;
          return (
            <section key={g.titulo} aria-label={g.titulo}>
              <h3 className="gh">
                {g.titulo} <span className="gh-n num">{lista.length}</span>
              </h3>
              <ol className="tl">
                {lista.map((e) => {
                  const d = dias(e);
                  const { etiqueta, icono } = TIPOS[e.tipo];
                  return (
                    <li key={`${e.tipo}-${e.id}-${e.fecha}`} className={tono(d)}>
                      <Link className="tl-a" to={`/expedientes/${e.id}`}>
                        <span className="dd">
                          <b className="num">{numeroDia(e.fecha)}</b>
                          {mesCorto(e.fecha)}
                          <small>{diaSemana(e.fecha)}</small>
                        </span>
                        <span className="eb">
                          <span className="et">
                            <Icon nombre={icono} tam="sm" />
                            <span>
                              {etiqueta} · <span className="num">{e.codigo}</span>
                            </span>
                          </span>
                          <span className="en">{e.detalle || e.titulo}</span>
                          {e.organo && <span className="eo">{e.organo}</span>}
                        </span>
                        <span className={`badge b-${tono(d)}`}>{cuando(d)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </>
  );
}
