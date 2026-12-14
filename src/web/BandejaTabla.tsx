import {
  createColumnHelper,
  rowSortingFeature,
  type SortingState,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { Link, useNavigate } from "react-router";
import type { ColumnaOrden, ExpedienteFila } from "../shared/expedientes";
import { estadoClase, estadoTexto, euros, TIPO_TEXTO } from "./etiquetas";
import { fechaNumerica } from "./fechas";

const features = tableFeatures({ rowSortingFeature });
const helper = createColumnHelper<typeof features, ExpedienteFila>();
const SIN_FILAS: ExpedienteFila[] = [];

const fecha = (valor: string | null) =>
  valor ? fechaNumerica(valor) : <span className="nul">—</span>;
const texto = (valor: string | null) =>
  valor === null ? <span className="nul">—</span> : <span title={valor}>{valor}</span>;

/** Los ids de columna son los de la lista blanca del servidor (`COLUMNAS_ORDEN`). */
const columnas = helper.columns([
  helper.accessor("codigo", {
    header: "Código",
    // El enlace lleva la consulta de la bandeja en el estado de la navegación; la ficha la devuelve.
    cell: (c) => (
      <Link
        className="code num"
        to={`/expedientes/${c.row.original.id}`}
        state={{ bandeja: window.location.search }}
      >
        {c.getValue()}
      </Link>
    ),
  }),
  helper.accessor("titulo", {
    header: "Título",
    cell: (c) => <span className="tit">{c.getValue()}</span>,
  }),
  helper.accessor("organo", { header: "Órgano de contratación", cell: (c) => texto(c.getValue()) }),
  helper.accessor("estado", {
    header: "Estado",
    cell: (c) => {
      const e = c.getValue();
      return e ? (
        <span className={`badge b-${estadoClase(e)}`}>{estadoTexto(e)}</span>
      ) : (
        texto(null)
      );
    },
  }),
  helper.accessor("tipo", {
    header: "Tipo",
    cell: (c) => {
      const t = c.getValue();
      return t ? TIPO_TEXTO[t] : texto(null);
    },
  }),
  helper.accessor("adjudicado", { header: "Adjud.", cell: (c) => texto(c.getValue()) }),
  helper.accessor("importe", {
    header: "Importe",
    cell: (c) => {
      const i = c.getValue();
      return i === null ? texto(null) : euros(i);
    },
  }),
  helper.accessor("fin", { header: "Fin contrato", cell: (c) => fecha(c.getValue()) }),
  helper.accessor("adjudicacion", { header: "Adjudicación", cell: (c) => fecha(c.getValue()) }),
  helper.accessor("oferta", { header: "Oferta", cell: (c) => fecha(c.getValue()) }),
]);

const NUMERICAS = new Set<string>(["importe"]);

type Props = {
  filas: ExpedienteFila[] | undefined;
  sort: ColumnaOrden;
  dir: "asc" | "desc";
  alOrdenar: (sort: ColumnaOrden, dir: "asc" | "desc") => void;
  cargando: boolean;
};

/** La rejilla: el servidor ya entrega la página ordenada; la tabla solo pinta y pide el cambio de orden. */
export function BandejaTabla({ filas, sort, dir, alOrdenar, cargando }: Props) {
  const navigate = useNavigate();
  const sorting: SortingState = [{ id: sort, desc: dir === "desc" }];
  const table = useTable({
    features,
    columns: columnas,
    data: filas ?? SIN_FILAS,
    manualSorting: true,
    enableSortingRemoval: false,
    state: { sorting },
    onSortingChange: (cambio) => {
      const nuevo = typeof cambio === "function" ? cambio(sorting) : cambio;
      const primero = nuevo[0];
      if (primero) alOrdenar(primero.id as ColumnaOrden, primero.desc ? "desc" : "asc");
    },
  });

  return (
    <section
      className="bj-scroll"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: la región con desplazamiento debe poder recorrerse con el teclado
      tabIndex={0}
      aria-label="Resultados"
      aria-busy={cargando}
    >
      <table className="bj-tabla">
        <caption className="sr">Expedientes</caption>
        <thead>
          {table.getHeaderGroups().map((grupo) => (
            <tr key={grupo.id}>
              {grupo.headers.map((h) => {
                const orden = h.column.getIsSorted();
                return (
                  <th
                    key={h.id}
                    scope="col"
                    className={NUMERICAS.has(h.column.id) ? "r" : undefined}
                    aria-sort={
                      orden === "asc" ? "ascending" : orden === "desc" ? "descending" : "none"
                    }
                  >
                    <button
                      type="button"
                      className={`bj-orden${NUMERICAS.has(h.column.id) ? " r" : ""}`}
                      onClick={h.column.getToggleSortingHandler()}
                    >
                      <table.FlexRender header={h} />
                      <span aria-hidden="true" className="bj-flecha">
                        {orden === "asc" ? "▲" : orden === "desc" ? "▼" : ""}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((fila) => (
            <tr
              key={fila.id}
              className="bj-tr"
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest("a")) {
                  navigate(`/expedientes/${fila.original.id}`, {
                    state: { bandeja: window.location.search },
                  });
                }
              }}
            >
              {fila.getAllCells().map((celda) => (
                <td
                  key={celda.id}
                  className={NUMERICAS.has(celda.column.id) ? "bj-td r num" : "bj-td"}
                >
                  <table.FlexRender cell={celda} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
