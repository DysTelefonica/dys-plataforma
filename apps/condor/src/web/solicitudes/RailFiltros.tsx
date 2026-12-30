import { useEffect, useState } from "react";
import {
  type BandejaSolicitud,
  type ConsultaSolicitudes,
  type ContadoresSolicitudes,
  type EstadoCatalogo,
  ETIQUETAS_TIPO,
  TIPOS_SOLICITUD,
  type TipoSolicitud,
} from "../../shared/solicitudes";

type Props = {
  filtros: ConsultaSolicitudes;
  contadores: ContadoresSolicitudes | undefined;
  estados: readonly EstadoCatalogo[];
  onBuscar: (q: string) => void;
  onAlternarTipo: (tipo: TipoSolicitud) => void;
  onCambiarEstado: (estado: number | undefined) => void;
  onCambiarBandeja: (bandeja: BandejaSolicitud) => void;
  onAlternarSoloAbiertas: (soloAbiertas: boolean) => void;
  onLimpiar: () => void;
};

const BANDEJAS: readonly { id: BandejaSolicitud; nombre: string }[] = [
  { id: "pendientes", nombre: "Pendientes de mi perfil" },
  { id: "calidad", nombre: "Revisión Calidad / RAC" },
  { id: "desarrollo", nombre: "Desarrollo y modificación" },
  { id: "todas", nombre: "Todas las solicitudes" },
];

/** Persistent filter rail: search box, work trays, request types and workflow state. */
export function RailFiltros({
  filtros,
  contadores,
  estados,
  onBuscar,
  onAlternarTipo,
  onCambiarEstado,
  onCambiarBandeja,
  onAlternarSoloAbiertas,
  onLimpiar,
}: Props) {
  const [texto, setTexto] = useState(filtros.q ?? "");

  useEffect(() => {
    setTexto(filtros.q ?? "");
  }, [filtros.q]);

  const totalPorTipo = contadores?.totalPorTipo ?? {};
  const hayFiltros =
    Boolean(filtros.q) ||
    Boolean(filtros.tipos?.length) ||
    filtros.estado !== undefined ||
    filtros.bandeja !== "pendientes" ||
    filtros.soloAbiertas;

  return (
    <aside className="sol-rail" aria-label="Filtros de búsqueda de solicitudes">
      <h2>Filtros de búsqueda</h2>

      <form
        className="sol-rail-buscador"
        onSubmit={(evento) => {
          evento.preventDefault();
          onBuscar(texto);
        }}
      >
        <label className="sol-label" htmlFor="sol-q">
          Código, expediente o nemotécnico
        </label>
        <input
          id="sol-q"
          type="search"
          value={texto}
          placeholder="PC-2026-0142, EXP-2026-0412…"
          onChange={(evento) => setTexto(evento.target.value)}
        />
        <button type="submit" className="btn sol-btn-compacto">
          Buscar
        </button>
      </form>

      <fieldset className="sol-grupo">
        <legend>Bandeja de trabajo</legend>
        {BANDEJAS.map((bandeja) => (
          <label key={bandeja.id} className="sol-check">
            <input
              type="radio"
              name="sol-bandeja"
              checked={filtros.bandeja === bandeja.id}
              onChange={() => onCambiarBandeja(bandeja.id)}
            />
            <span>{bandeja.nombre}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="sol-grupo">
        <legend>Tipo de solicitud</legend>
        {TIPOS_SOLICITUD.map((tipo) => (
          <label key={tipo} className="sol-check">
            <input
              type="checkbox"
              checked={filtros.tipos?.includes(tipo) ?? false}
              onChange={() => onAlternarTipo(tipo)}
            />
            <span>
              {ETIQUETAS_TIPO[tipo]}
              <span className="sol-cuenta num">{totalPorTipo[tipo] ?? 0}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="sol-grupo">
        <label className="sol-label" htmlFor="sol-estado">
          Estado del flujo
        </label>
        <select
          id="sol-estado"
          value={filtros.estado === undefined ? "" : String(filtros.estado)}
          onChange={(evento) =>
            onCambiarEstado(evento.target.value === "" ? undefined : Number(evento.target.value))
          }
        >
          <option value="">Todos los estados</option>
          {estados.map((estado) => (
            <option key={estado.id} value={estado.id}>
              {estado.id} · {estado.nombre}
            </option>
          ))}
        </select>
      </div>

      <label className="sol-check">
        <input
          type="checkbox"
          checked={filtros.soloAbiertas}
          onChange={(evento) => onAlternarSoloAbiertas(evento.target.checked)}
        />
        <span>Solo solicitudes no finalizadas</span>
      </label>

      <button
        type="button"
        className="btn sol-btn-compacto"
        onClick={onLimpiar}
        disabled={!hayFiltros}
      >
        Limpiar filtros
      </button>
    </aside>
  );
}
