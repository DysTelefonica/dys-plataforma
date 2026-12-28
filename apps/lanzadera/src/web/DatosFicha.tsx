import type { FichaPersona } from "../shared/personas";
import { filasDeFicha } from "./ficha";

/** Los datos de una persona, de solo lectura: un par «dato, valor» por línea. */
export function DatosFicha({ ficha }: { ficha: FichaPersona }) {
  return (
    <dl className="kv ficha">
      {filasDeFicha(ficha).map(({ etiqueta, valor }) => (
        <div key={etiqueta} className="ficha-fila">
          <dt>{etiqueta}</dt>
          <dd>{valor}</dd>
        </div>
      ))}
    </dl>
  );
}
