import type { FichaConCuenta } from "../shared/personas";
import { filasDeFicha } from "./ficha";

/** Pares «dato, valor», uno por línea, de solo lectura. */
export function ListaDeDatos({ filas }: { filas: { etiqueta: string; valor: string }[] }) {
  return (
    <dl className="kv ficha">
      {filas.map(({ etiqueta, valor }) => (
        <div key={etiqueta} className="ficha-fila">
          <dt>{etiqueta}</dt>
          <dd>{valor}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Los datos de una persona, de solo lectura: un par «dato, valor» por línea. */
export function DatosFicha({ ficha, propia }: { ficha: FichaConCuenta; propia?: boolean }) {
  return <ListaDeDatos filas={filasDeFicha(ficha, propia)} />;
}
