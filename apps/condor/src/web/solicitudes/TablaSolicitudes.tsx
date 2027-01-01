import { Link } from "react-router";
import type { FilaSolicitud } from "../../shared/solicitudes";
import { o } from "./formato";

const COLUMNAS = [
  "Código",
  "Estado",
  "Tipo",
  "Nemotécnico",
  "Responsable técnico",
  "Responsable de calidad",
] as const;

export const idEnlace = (id: number | string) => `solicitud-${id}`;

type Props = {
  filas: FilaSolicitud[];
  ocupada: boolean;
  /** Filters of the list, which the record keeps in its address. */
  consulta: string;
  /** Number of the open solicitud, as it is in the address. */
  abierta: string | undefined;
};

/** Visible columns of `lstResultados` (`frmBuscarSolicitudes`). The link covers its whole row. */
export function TablaSolicitudes({ filas, ocupada, consulta, abierta }: Props) {
  const [, estado, tipo, nemotecnico, tecnico, calidad] = COLUMNAS;
  return (
    <table className="sol-tabla" aria-label="Solicitudes" aria-busy={ocupada}>
      <thead>
        <tr>
          {COLUMNAS.map((columna) => (
            <th key={columna} scope="col">
              {columna}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((fila) => (
          <tr key={fila.id}>
            <th scope="row">
              <Link
                id={idEnlace(fila.id)}
                to={{ pathname: `/solicitudes/${fila.id}`, search: consulta }}
                aria-current={String(fila.id) === abierta ? "true" : undefined}
              >
                {fila.codigo}
              </Link>
            </th>
            <td data-l={estado}>
              <span className="badge b-gry">{o(fila.estado, "Desconocido")}</span>
            </td>
            <td data-l={tipo}>{fila.tipoNombre}</td>
            <td data-l={nemotecnico}>{o(fila.nemotecnico)}</td>
            <td data-l={tecnico}>{o(fila.responsableTecnico)}</td>
            <td data-l={calidad}>{o(fila.responsableCalidad)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
