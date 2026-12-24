import { useQuery } from "@tanstack/react-query";
import { type ConsultaExpedientes, RANGOS_FECHA, TIPOS } from "../shared/expedientes";
import { TAREAS, type TareaId } from "../shared/tareas";
import { fetchFiltros } from "./api";
import { estadoTexto, TIPO_TEXTO } from "./etiquetas";

type Props = {
  consulta: ConsultaExpedientes;
  cambiar: (cambios: Partial<ConsultaExpedientes>) => void;
};

/** Valor vacío de un campo = quitar el filtro. */
const o = (valor: string) => (valor === "" ? undefined : valor);

export function BandejaFiltros({ consulta, cambiar }: Props) {
  const filtros = useQuery({ queryKey: ["filtros"], queryFn: fetchFiltros, staleTime: 300_000 });

  return (
    <section id="bj-filtros" className="card bj-filtros" aria-label="Filtros">
      <div className="fld">
        <label htmlFor="f-tarea">Lista de trabajo</label>
        <select
          id="f-tarea"
          value={consulta.tarea ?? ""}
          onChange={(e) =>
            cambiar({ tarea: e.target.value ? (Number(e.target.value) as TareaId) : undefined })
          }
        >
          <option value="">Todas</option>
          {TAREAS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nombre}
            </option>
          ))}
        </select>
      </div>
      <div className="fld">
        <label htmlFor="f-estado">Estado</label>
        <select
          id="f-estado"
          value={consulta.estado ?? ""}
          onChange={(e) => cambiar({ estado: o(e.target.value) })}
        >
          <option value="">Todos</option>
          {filtros.data?.estados.map((e) => (
            <option key={e} value={e}>
              {estadoTexto(e)}
            </option>
          ))}
        </select>
      </div>
      <div className="fld bj-ancho">
        <label htmlFor="f-organo">Órgano de contratación</label>
        <select
          id="f-organo"
          value={consulta.organo ?? ""}
          onChange={(e) => cambiar({ organo: e.target.value ? Number(e.target.value) : undefined })}
        >
          <option value="">Todos</option>
          {filtros.data?.organos.map((x) => (
            <option key={x.id} value={x.id}>
              {x.nombre}
            </option>
          ))}
        </select>
      </div>
      <div className="fld">
        <label htmlFor="f-tipo">Tipo</label>
        <select
          id="f-tipo"
          value={consulta.tipo ?? ""}
          onChange={(e) =>
            cambiar({ tipo: (o(e.target.value) as (typeof TIPOS)[number]) ?? undefined })
          }
        >
          <option value="">Todos</option>
          {TIPOS.map((t) => (
            <option key={t} value={t}>
              {TIPO_TEXTO[t]}
            </option>
          ))}
        </select>
      </div>
      <div className="fld">
        <label htmlFor="f-adj">Adjudicado</label>
        <select
          id="f-adj"
          value={consulta.adjudicado ?? ""}
          onChange={(e) => cambiar({ adjudicado: (o(e.target.value) as "Sí" | "No") ?? undefined })}
        >
          <option value="">Todos</option>
          <option value="Sí">Sí</option>
          <option value="No">No</option>
        </select>
      </div>
      {RANGOS_FECHA.map(({ clave, etiqueta }) => (
        <fieldset key={clave} className="bj-rango">
          <legend className="bj-leg">{etiqueta}</legend>
          <div className="fld">
            <label htmlFor={`f-${clave}-d`}>Desde</label>
            <input
              id={`f-${clave}-d`}
              type="date"
              value={consulta[`${clave}Desde`] ?? ""}
              max={consulta[`${clave}Hasta`]}
              onChange={(e) => cambiar({ [`${clave}Desde`]: o(e.target.value) })}
            />
          </div>
          <div className="fld">
            <label htmlFor={`f-${clave}-h`}>Hasta</label>
            <input
              id={`f-${clave}-h`}
              type="date"
              value={consulta[`${clave}Hasta`] ?? ""}
              min={consulta[`${clave}Desde`]}
              onChange={(e) => cambiar({ [`${clave}Hasta`]: o(e.target.value) })}
            />
          </div>
        </fieldset>
      ))}
    </section>
  );
}
