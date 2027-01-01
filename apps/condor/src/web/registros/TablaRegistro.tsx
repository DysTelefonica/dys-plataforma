import { fecha, o } from "../solicitudes/formato";
import type { Linea, Registro } from "./definiciones";

/** With seconds, as in the Access. */
export const fechaYHora = (guardada: string): string =>
  `${fecha(guardada)} ${guardada.slice(11, 19)}`;

/** As stored, or «N/A» if it is empty. */
export const textoDe = <Fila extends Linea>(fila: Fila, clave: keyof Fila): string => {
  const valor = fila[clave];
  return o(valor === null ? null : String(valor));
};

/** In one line and short. Names, tables and modules fit whole: only the free texts are longer. */
export function recortar(texto: string): string {
  const linea = texto.replace(/\s+/g, " ");
  const inicio = /^.{100}(?=.)/u.exec(linea)?.[0];
  return inicio ? `${inicio.trimEnd()}…` : linea;
}

type Props<Fila extends Linea> = {
  registro: Registro<Fila>;
  filas: Fila[];
  ocupada: boolean;
  abrir: (fila: Fila) => void;
};

/** Visible columns of `lstResultados` in each log of the Access. A click anywhere on the line opens its detail. */
export function TablaRegistro<Fila extends Linea>(props: Props<Fila>) {
  const { registro, filas, ocupada, abrir } = props;
  const campos = registro.campos.filter((campo) => !campo.soloDetalle);
  return (
    <table className="sol-tabla reg-tabla" aria-label={registro.titulo} aria-busy={ocupada}>
      <thead>
        <tr>
          <th scope="col">Fecha y hora</th>
          {campos.map(({ etiqueta }) => (
            <th key={etiqueta} scope="col">
              {etiqueta}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((fila) => (
          <tr key={fila.id}>
            <th scope="row" data-l="Fecha y hora">
              <button
                type="button"
                className="reg-abrir"
                aria-haspopup="dialog"
                onClick={() => abrir(fila)}
              >
                {fechaYHora(fila.fecha)}
                <span className="sr">, ver el detalle</span>
              </button>
            </th>
            {campos.map(({ etiqueta, clave }) => (
              <td
                key={etiqueta}
                data-l={etiqueta}
                className={typeof fila[clave] === "number" ? "num" : undefined}
              >
                {recortar(textoDe(fila, clave))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
