import type { FilaSolicitud } from "../../shared/solicitudes";

const o = (valor: string | null, falta = "N/A") => valor?.trim() || falta;

const COLUMNAS = [
  "Código",
  "Estado",
  "Tipo",
  "Nemotécnico",
  "Responsable técnico",
  "Responsable de calidad",
] as const;

/** Visible columns of `lstResultados` (`frmBuscarSolicitudes`); the rows do not open anything yet. */
export function TablaSolicitudes({ filas, ocupada }: { filas: FilaSolicitud[]; ocupada: boolean }) {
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
            <th scope="row">{fila.codigo}</th>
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
