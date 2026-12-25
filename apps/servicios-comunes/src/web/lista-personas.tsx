import { useState } from "react";
import { resumirPersonas } from "./personas";

type Props = {
  etiqueta: string;
  nombres: readonly string[];
  /** Texto cuando no hay nadie. */
  vacio: string;
  /** Cuántos nombres se ven antes del «+n». */
  visibles?: number;
};

/**
 * «Solicita: A, B +2». El «+n» es un botón: con teclado o lector de pantalla se despliega la lista
 * completa; el nombre accesible del botón dice cuántas personas quedan.
 */
export function ListaPersonas({ etiqueta, nombres, vacio, visibles = 2 }: Props) {
  const [abierta, setAbierta] = useState(false);
  if (nombres.length === 0) {
    return (
      <p className="meta">
        {etiqueta}: {vacio}
      </p>
    );
  }
  const { primeros, resto } = resumirPersonas(nombres, visibles);
  const mostrados = abierta ? nombres : primeros;
  return (
    <p className="meta" title={nombres.join(", ")}>
      {etiqueta}: {mostrados.join(", ")}
      {resto > 0 && (
        <>
          {" "}
          <button
            type="button"
            className="mas"
            aria-expanded={abierta}
            aria-label={
              abierta
                ? `${etiqueta}: mostrar solo las primeras`
                : `${etiqueta}: ver las otras ${resto} ${resto === 1 ? "persona" : "personas"}`
            }
            onClick={() => setAbierta(!abierta)}
          >
            {abierta ? "menos" : `+${resto}`}
          </button>
        </>
      )}
    </p>
  );
}
