import { Link } from "react-router";
import { type EstadoNc, TITULOS_ESTADO } from "../shared/estado";
import { COLUMNAS_NC, type PaginaNc } from "../shared/nc-proyecto";
import type { ConsultaBase } from "./definir-busqueda";
import { fecha } from "./definir-busqueda";
import { COLUMNAS } from "./filtros-nc";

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
export const Celda = ({ rotulo, valor }: { rotulo: string; valor: string }) => (
  <td data-l={valor ? rotulo : undefined}>{valor}</td>
);

/** Lo que recibe la tabla de una búsqueda. */
export type PropsTabla<F> = {
  filas: F[];
  sort: string;
  dir: ConsultaBase["dir"];
  alOrdenar: (sort: string, dir: ConsultaBase["dir"]) => void;
  /** La búsqueda de esta lista, para volver a ella desde la ficha. */
  busqueda: string;
};

export function CabeceraOrdenable({
  columnas,
  sort,
  dir,
  alOrdenar,
}: { columnas: [clave: string, titulo: string][] } & Omit<
  PropsTabla<unknown>,
  "filas" | "busqueda"
>) {
  return (
    <thead>
      <tr>
        {columnas.map(([c, titulo]) => {
          const orden = c !== sort ? "none" : dir === "asc" ? "ascending" : "descending";
          return (
            <th key={c} scope="col" aria-sort={orden}>
              <button
                type="button"
                onClick={() => alOrdenar(c, orden === "ascending" ? "desc" : "asc")}
              >
                {titulo}
                <span className="flecha" aria-hidden="true">
                  {orden === "none" ? "" : dir === "asc" ? "↑" : "↓"}
                </span>
              </button>
            </th>
          );
        })}
      </tr>
    </thead>
  );
}

export function BuscarTabla({ filas, busqueda, ...orden }: PropsTabla<PaginaNc["items"][number]>) {
  return (
    <table>
      <CabeceraOrdenable columnas={COLUMNAS_NC.map((c) => [c, COLUMNAS[c]])} {...orden} />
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
