import { useId, useState } from "react";
import type { OpcionesFiltros } from "../../shared/solicitudes";
import type { Filtros } from "../registros/filtros";
import { Selector } from "../solicitudes/FiltrosSolicitudes";

type Props = {
  filtros: Filtros;
  /** Undefined while loading and after an error. */
  opciones: OpcionesFiltros | undefined;
  cambiar: (cambios: Filtros) => void;
  quitar: () => void;
};

/** Filters of `frmBuscarExpediente` at 26be0a2, in the order of its form. */
export function FiltrosExpedientes({ filtros, opciones, cambiar, quitar }: Props) {
  const id = useId();
  const { q = "", responsableCalidad, jefeProyecto } = filtros;
  const [texto, setTexto] = useState(q);
  const [aplicado, setAplicado] = useState(q);
  // The URL changed from outside: back or forward.
  if (q !== aplicado) {
    setAplicado(q);
    setTexto(q);
  }
  // As in the Access, what is typed counts from any control.
  const aplicar = (cambios: Filtros = {}) => cambiar({ q: texto.trim(), ...cambios });

  return (
    <search className="sol-filtros reg-filtros" aria-label="Filtros de expedientes">
      <h2>Filtros</h2>
      <Selector
        etiqueta="Responsable de calidad"
        valor={responsableCalidad && Number(responsableCalidad)}
        opciones={opciones?.responsablesCalidad ?? []}
        alCambiar={(v) => aplicar({ responsableCalidad: v })}
      />
      <form
        className="sol-campo"
        onSubmit={(e) => {
          e.preventDefault();
          aplicar();
        }}
      >
        <label htmlFor={id}>Palabra clave (código o nemotécnico)</label>
        <div className="reg-busqueda">
          <input
            id={id}
            type="search"
            maxLength={120}
            autoComplete="off"
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              if (!e.target.value && q) aplicar({ q: "" });
            }}
          />
          <button type="submit" className="btn sm">
            Buscar
          </button>
        </div>
      </form>
      <Selector
        etiqueta="Responsable técnico"
        valor={jefeProyecto && Number(jefeProyecto)}
        opciones={opciones?.responsablesTecnicos ?? []}
        alCambiar={(v) => aplicar({ jefeProyecto: v })}
      />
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
    </search>
  );
}
