import { Link, useLocation } from "react-router";
import type { FilaExpediente } from "../../shared/expedientes";
import { o } from "../solicitudes/formato";
import { fechaSiHay } from "./DatosExpediente";

const COLUMNAS = [
  "Cod. Exp",
  "Nemotécnico",
  "F. Inicio",
  "F. Fin",
  "Resp. Técnico",
  "RAC Asignado",
] as const;

export const idEnlace = (id: number | string) => `expediente-${id}`;

/** Visible columns of `lstResultados` (`frmBuscarExpediente.cls:132` at 26be0a2). The link covers its whole row. */
export function TablaExpedientes({
  filas,
  ocupada,
}: {
  filas: FilaExpediente[];
  ocupada: boolean;
}) {
  const { pathname, search } = useLocation();
  const [codigo, nemotecnico, inicio, fin, tecnico, rac] = COLUMNAS;
  return (
    <table className="sol-tabla reg-tabla exp-tabla" aria-label="Expedientes" aria-busy={ocupada}>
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
            <th scope="row" data-l={codigo}>
              {/* The code can be missing: its name also says which one it opens. */}
              <Link
                id={idEnlace(fila.id)}
                to={`/expedientes/${fila.id}`}
                state={{ desde: `${pathname}${search}` }}
                aria-label={`${o(fila.codigo)}, expediente ${fila.id}`}
              >
                {o(fila.codigo)}
              </Link>
            </th>
            <td data-l={nemotecnico}>{o(fila.nemotecnico)}</td>
            <td data-l={inicio} className="num">
              {fechaSiHay(fila.fechaInicio)}
            </td>
            <td data-l={fin} className="num">
              {fechaSiHay(fila.fechaFin)}
            </td>
            <td data-l={tecnico}>{o(fila.responsableTecnico)}</td>
            <td data-l={rac}>{o(fila.rac)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
