import { type KeyboardEvent, useId, useRef, useState } from "react";
import type { Me } from "../../shared/me";
import type { Opcion, OpcionesFiltros } from "../../shared/solicitudes";
import { Icon } from "../Icon";
import { type Filtros, numeroDeFiltros } from "./filtros";

const SIN_OPCIONES: OpcionesFiltros = {
  tipos: [],
  estados: [],
  responsablesTecnicos: [],
  responsablesCalidad: [],
  suministradores: [],
};

export function Selector({
  etiqueta,
  valor = "",
  opciones,
  disabled,
  alCambiar,
}: {
  etiqueta: string;
  valor?: string | number;
  opciones: Opcion<string | number>[];
  disabled?: boolean;
  alCambiar: (valor: string) => void;
}) {
  const id = useId();
  return (
    <div className="sol-campo">
      <label htmlFor={id}>{etiqueta}</label>
      <select id={id} value={valor} disabled={disabled} onChange={(e) => alCambiar(e.target.value)}>
        <option value="">Todos</option>
        {/* A shared link can bring a value that is not in the list: without this it would read «Todos». */}
        {valor !== "" && !opciones.some((o) => o.id === valor) && (
          <option value={valor}>N.º {valor}</option>
        )}
        {opciones.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nombre || "N/A"}
          </option>
        ))}
      </select>
    </div>
  );
}

function Casilla({
  etiqueta,
  marcada,
  alCambiar,
}: {
  etiqueta: string;
  marcada: boolean;
  alCambiar: (marcada: boolean) => void;
}) {
  return (
    <label className="sol-casilla">
      <input type="checkbox" checked={marcada} onChange={(e) => alCambiar(e.target.checked)} />
      {etiqueta}
    </label>
  );
}

type Props = {
  filtros: Filtros;
  rol: Me["rol"];
  /** Undefined while loading, after an error and for the Técnico. */
  opciones: OpcionesFiltros | undefined;
  /** Beside an open record they fold into a button, to leave it their width. */
  plegables: boolean;
  cambiar: (cambios: Partial<Filtros>) => void;
  quitar: () => void;
};

/** Search of `frmBuscarSolicitudes` and its `frmFiltrosAvanzadosSolicitudes`, which the Técnico does not have. */
export function FiltrosSolicitudes({ filtros, rol, opciones, plegables, cambiar, quitar }: Props) {
  const idTexto = useId();
  const idControles = useId();
  const boton = useRef<HTMLButtonElement>(null);
  const [desplegados, setDesplegados] = useState(false);
  // Each time that a record opens, they start folded.
  if (!plegables && desplegados) setDesplegados(false);
  const [texto, setTexto] = useState(filtros.q);
  const [aplicado, setAplicado] = useState(filtros.q);
  // The URL changed from outside: back, forward or a menu entry.
  if (filtros.q !== aplicado) {
    setAplicado(filtros.q);
    setTexto(filtros.q);
  }
  const avanzados =
    filtros.tipo ||
    filtros.estado ||
    filtros.suministrador ||
    filtros.responsableTecnico ||
    filtros.responsableCalidad;
  const [abiertos] = useState(() => Boolean(avanzados) || matchMedia("(min-width: 901px)").matches);

  const { tipos, estados, responsablesTecnicos, responsablesCalidad, suministradores } =
    opciones ?? SIN_OPCIONES;
  const marcados = filtros.estado ?? [];
  const desconocidos = opciones ? marcados.filter((id) => !estados.some((e) => e.id === id)) : [];
  // What is typed counts from any control, without having to press «Buscar» first.
  const aplicar = (cambios: Partial<Filtros> = {}) => cambiar({ q: texto.trim(), ...cambios });
  const numero = (valor: string) => (valor ? Number(valor) : undefined);
  const puestos = numeroDeFiltros(filtros);
  const alPulsar = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !desplegados) return;
    // Otherwise the browser also empties the search box, which would change the filters.
    e.preventDefault();
    setDesplegados(false);
    boton.current?.focus();
  };

  return (
    <search className="sol-filtros" aria-label="Filtros de solicitudes" onKeyDown={alPulsar}>
      <h2>
        {plegables ? (
          <button
            ref={boton}
            type="button"
            className="btn sm"
            aria-expanded={desplegados}
            aria-controls={idControles}
            onClick={() => setDesplegados(!desplegados)}
          >
            Filtros{puestos > 0 && ` (${puestos} ${puestos === 1 ? "activo" : "activos"})`}
            <Icon nombre="down" tam="sm" />
          </button>
        ) : (
          "Filtros"
        )}
      </h2>
      <div id={idControles} className="sol-controles" hidden={plegables && !desplegados}>
        <form
          className="sol-campo"
          onSubmit={(e) => {
            e.preventDefault();
            aplicar();
          }}
        >
          <label htmlFor={idTexto}>Código, nemotécnico o expediente</label>
          <input
            id={idTexto}
            type="search"
            maxLength={120}
            autoComplete="off"
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              if (!e.target.value && filtros.q) aplicar({ q: "" });
            }}
          />
          <button type="submit" className="btn sm">
            Buscar
          </button>
        </form>
        {rol !== "tecnico" && (
          <Casilla
            etiqueta="Solo mis solicitudes"
            marcada={filtros.soloMias}
            alCambiar={(soloMias) => aplicar({ soloMias })}
          />
        )}
        <Casilla
          etiqueta="Solo tareas pendientes"
          marcada={filtros.soloPendientes}
          alCambiar={(soloPendientes) => aplicar({ soloPendientes })}
        />
        {rol !== "tecnico" && (
          <details open={abiertos}>
            <summary>Más filtros</summary>
            <Selector
              etiqueta="Tipo"
              valor={filtros.tipo}
              opciones={tipos}
              alCambiar={(tipo) => aplicar({ tipo: tipo || undefined })}
            />
            <fieldset disabled={filtros.soloPendientes}>
              <legend>Estado</legend>
              {filtros.soloPendientes && (
                <p className="sub">No se puede elegir con «Solo tareas pendientes».</p>
              )}
              {[...estados, ...desconocidos.map((id) => ({ id, nombre: "" }))].map((estado) => (
                <Casilla
                  key={estado.id}
                  etiqueta={estado.nombre || "Desconocido"}
                  marcada={marcados.includes(estado.id)}
                  alCambiar={(marcada) =>
                    aplicar({
                      estado: marcada
                        ? [...marcados, estado.id].sort((a, b) => a - b)
                        : marcados.filter((id) => id !== estado.id),
                    })
                  }
                />
              ))}
            </fieldset>
            <Selector
              etiqueta="Suministrador"
              valor={filtros.suministrador}
              opciones={suministradores}
              alCambiar={(v) => aplicar({ suministrador: numero(v) })}
            />
            <Selector
              etiqueta="Responsable técnico"
              valor={filtros.responsableTecnico}
              opciones={responsablesTecnicos}
              disabled={filtros.soloMias}
              alCambiar={(v) => aplicar({ responsableTecnico: numero(v) })}
            />
            <Selector
              etiqueta="Responsable de calidad"
              valor={filtros.responsableCalidad}
              opciones={responsablesCalidad}
              disabled={filtros.soloMias}
              alCambiar={(v) => aplicar({ responsableCalidad: numero(v) })}
            />
            {filtros.soloMias && (
              <p className="sub">Los responsables no se aplican con «Solo mis solicitudes».</p>
            )}
          </details>
        )}
        <button
          type="button"
          className="btn sm"
          onClick={() => {
            setTexto("");
            quitar();
          }}
        >
          Quitar filtros
        </button>
      </div>
    </search>
  );
}
