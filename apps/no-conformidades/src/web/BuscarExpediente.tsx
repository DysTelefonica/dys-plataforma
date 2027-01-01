import { useEffect, useRef, useState } from "react";
import type { PersonaElegible } from "../shared/alta-proyecto";
import { Icon } from "./Icon";
import { idDe } from "./NuevaCampos";
import { NuevaExpediente } from "./NuevaExpediente";

/**
 * Busca el expediente por el que se filtra, con el mismo buscador que el alta. La «Palabra clave» del Access
 * (Form_FormNCProyectoGestion.cls:190-266, Form_FormNCProyectoSeguimientoTareas.cls:15-107 y
 * Form_FormNCProyectoSeguimientoNC.cls:14-106).
 */
export function BuscarExpediente({
  calidad,
  alElegir,
}: {
  calidad: Pick<PersonaElegible, "id" | "nombre">[];
  alElegir: (id: number) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (abierto) document.getElementById(idDe("idExpediente"))?.focus();
  }, [abierto]);
  return (
    <>
      <div>
        <button
          type="button"
          className="btn"
          ref={boton}
          aria-expanded={abierto}
          onClick={() => setAbierto(!abierto)}
        >
          <Icon nombre="search" />
          Buscar expediente
        </button>
      </div>
      {abierto && (
        <NuevaExpediente
          calidad={calidad}
          elegido={undefined}
          errores={{}}
          filtro
          alElegir={({ id }) => {
            setAbierto(false);
            // Lo que se ha pulsado desaparece.
            boton.current?.focus();
            alElegir(id);
          }}
        />
      )}
    </>
  );
}
