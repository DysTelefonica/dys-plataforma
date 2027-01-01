import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import { Icon } from "./Icon";

type Props = {
  etiqueta: string;
  /** Beside an open record they fold into a button, to leave it their width. */
  plegables: boolean;
  /** How many filters are on. */
  puestos: number;
  children: ReactNode;
};

/** Box of the filters of a list. */
export function PanelFiltros({ etiqueta, plegables, puestos, children }: Props) {
  const idControles = useId();
  const boton = useRef<HTMLButtonElement>(null);
  const [desplegados, setDesplegados] = useState(false);
  // Each time that a record opens, they start folded.
  if (!plegables && desplegados) setDesplegados(false);
  const alPulsar = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !desplegados) return;
    // Otherwise the browser also empties the search box, which would change the filters.
    e.preventDefault();
    setDesplegados(false);
    boton.current?.focus();
  };

  return (
    <search className="sol-filtros" aria-label={etiqueta} onKeyDown={alPulsar}>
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
        {children}
      </div>
    </search>
  );
}
