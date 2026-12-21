import { useState } from "react";
import type { Consulta } from "../shared/busqueda";
import { Dialogo } from "./Dialogo";

/** Las dos opciones de `FormEleccionTipoConsulta` (`ListaTipoConsulta.RowSource`), con su texto. */
const OPCIONES: { valor: Consulta; texto: string }[] = [
  { valor: "completa", texto: "Consulta Completa" },
  { valor: "simple", texto: "Consulta Simple" },
];

/**
 * El diálogo «Tipo de consulta» del legacy que precede a todo Excel de la búsqueda: «Consulta Completa»
 * o «Consulta Simple», esta última preseleccionada (`EstablecerLista`, `Selected(1) = True`).
 * «Ejecutar consulta» cierra el diálogo y entrega la elección; «Salir» lo cierra sin exportar.
 */
export function DialogoConsulta({
  onEjecutar,
  onCerrar,
}: {
  onEjecutar: (consulta: Consulta) => void;
  onCerrar: () => void;
}) {
  const [consulta, setConsulta] = useState<Consulta>("simple");
  return (
    <Dialogo titulo="Tipo de consulta" icono="download" onCerrar={onCerrar}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onEjecutar(consulta);
        }}
      >
        <div className="db">
          <fieldset className="dur">
            <legend>Elija el tipo de consulta</legend>
            <div className="seg">
              {OPCIONES.map((o) => (
                <label key={o.valor}>
                  <input
                    type="radio"
                    name="tipo-consulta"
                    value={o.valor}
                    checked={consulta === o.valor}
                    onChange={() => setConsulta(o.valor)}
                  />
                  {o.texto}
                </label>
              ))}
            </div>
            <p className="hint">
              La simple lleva 13 columnas; la completa, todas las del expediente.
            </p>
          </fieldset>
        </div>
        <div className="dfoot">
          <button type="button" className="btn" onClick={onCerrar}>
            Salir
          </button>
          <button type="submit" className="btn pri">
            Ejecutar consulta
          </button>
        </div>
      </form>
    </Dialogo>
  );
}
