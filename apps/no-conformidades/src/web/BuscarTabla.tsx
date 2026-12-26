import { Link } from "react-router";
import { type EstadoNc, TITULOS_ESTADO } from "../shared/estado";
import { COLUMNAS_NC, type ColumnaNc, type PaginaNc } from "../shared/nc-proyecto";
import { COLUMNAS, fecha } from "./filtros-nc";

const COLOR: Record<EstadoNc, "red" | "amb" | "grn" | "blu" | "gry"> = {
  BORRADA: "gry",
  REGISTRADA: "blu",
  PLANIFICADA: "blu",
  ENEJECUCION: "blu",
  ENEJECUCIONFUERADEPLAZO: "red",
  ACSSINTAREAS: "amb",
  Cerrada: "grn",
  CERRADAPTECE: "amb",
  CERRADAPTECECADUCADA: "red",
  CERRADACENOCONFORME: "red",
};

export const Estado = ({ estado }: { estado: EstadoNc }) => (
  <span className={`badge b-${COLOR[estado]}`}>{TITULOS_ESTADO[estado]}</span>
);

/** Una celda con su rótulo para la ventana estrecha, donde no se ve la cabecera; vacía, sin él. */
const Celda = ({ rotulo, valor }: { rotulo: string; valor: string }) => (
  <td data-l={valor ? rotulo : undefined}>{valor}</td>
);

type Props = {
  filas: PaginaNc["items"];
  sort: ColumnaNc;
  dir: "asc" | "desc";
  alOrdenar: (sort: ColumnaNc, dir: "asc" | "desc") => void;
  /** La búsqueda de esta lista, para volver a ella desde la ficha. */
  busqueda: string;
};

export function BuscarTabla({ filas, sort, dir, alOrdenar, busqueda }: Props) {
  return (
    <table>
      <thead>
        <tr>
          {COLUMNAS_NC.map((c) => {
            const orden = c !== sort ? "none" : dir === "asc" ? "ascending" : "descending";
            return (
              <th key={c} scope="col" aria-sort={orden}>
                <button
                  type="button"
                  onClick={() => alOrdenar(c, orden === "ascending" ? "desc" : "asc")}
                >
                  {COLUMNAS[c]}
                  <span className="flecha" aria-hidden="true">
                    {orden === "none" ? "" : dir === "asc" ? "↑" : "↓"}
                  </span>
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {filas.map((f) => (
          <tr key={f.id}>
            <td>
              <Link className="codigo" to={`/proyecto/${f.id}`} state={{ busqueda }}>
                {f.codigo}
              </Link>
            </td>
            <td>
              {f.descripcion}
              {f.vinculadaCon && <div className="sub">Vinculada con {f.vinculadaCon}</div>}
            </td>
            <Celda rotulo={COLUMNAS.expediente} valor={f.expediente} />
            <td>
              <Estado estado={f.estado} />
            </td>
            <Celda rotulo={COLUMNAS.apertura} valor={fecha(f.apertura)} />
            <Celda rotulo={COLUMNAS.cierre} valor={fecha(f.cierre)} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}
