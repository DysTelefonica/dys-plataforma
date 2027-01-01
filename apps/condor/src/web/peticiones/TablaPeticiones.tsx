import { Link } from "react-router";
import type { FilaPeticion } from "../../shared/peticiones";
import { fecha, o } from "../solicitudes/formato";
import { RESULTADOS } from "./filtros";

const COLUMNAS = [
  "Expediente",
  "Nemotécnico",
  "Sub-suministrador",
  "Tipo",
  "Resultado",
  "ID Solicitud",
  "Resp. Calidad",
  "Fecha alta",
] as const;

const COLORES: Record<string, string> = { APROBADA: "b-grn", RECHAZADA: "b-red" };

/** `EtiquetaResultado` (`PeticionSubFormHelper.bas:177` at 26be0a2): any other value is shown as stored. */
export function Resultado({ guardado }: { guardado: string }) {
  const clave = guardado.trim().toUpperCase();
  const nombre = RESULTADOS.find(({ id }) => id === clave)?.nombre ?? o(guardado);
  return <span className={`badge ${COLORES[clave] ?? "b-gry"}`}>{nombre}</span>;
}

export const idEnlace = (id: number | string) => `peticion-${id}`;

type Props = {
  filas: FilaPeticion[];
  ocupada: boolean;
  /** Filters of the list, which the record keeps in its address. */
  consulta: string;
  /** Number of the open petition, as it is in the address. */
  abierta: string | undefined;
};

/** Visible columns of `lstResultados` (`frmPeticionesSub`), with their names. The link covers its whole row. */
export function TablaPeticiones({ filas, ocupada, consulta, abierta }: Props) {
  const [expediente, nemotecnico, subsuministrador, tipo, resultado, solicitud, calidad, alta] =
    COLUMNAS;
  return (
    <table className="sol-tabla pet-tabla" aria-label="Peticiones" aria-busy={ocupada}>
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
            <th scope="row" data-l={expediente}>
              {/* Several petitions can have the same expediente: its name also says which one it opens. */}
              <Link
                id={idEnlace(fila.id)}
                to={{ pathname: `/peticiones/${fila.id}`, search: consulta }}
                aria-label={`${o(fila.codigoExpediente)}, petición ${fila.id}`}
                aria-current={String(fila.id) === abierta ? "true" : undefined}
              >
                {o(fila.codigoExpediente)}
              </Link>
            </th>
            <td data-l={nemotecnico}>{o(fila.nemotecnico)}</td>
            <td data-l={subsuministrador}>{o(fila.subsuministrador)}</td>
            <td data-l={tipo}>{o(fila.tipo)}</td>
            <td data-l={resultado}>
              <Resultado guardado={fila.resultado} />
            </td>
            <td data-l={solicitud}>{fila.idSolicitud || "Pendiente"}</td>
            <td data-l={calidad}>{o(fila.responsableCalidad)}</td>
            <td data-l={alta}>{fecha(fila.fechaCreacion)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
