import { type UseQueryResult, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ComponentType, type ReactNode, useRef, useState } from "react";
import { Link, Navigate } from "react-router";
import { ErrorApi } from "./api";
import { BuscarFiltros } from "./BuscarFiltros";
import type { PropsTabla } from "./BuscarTabla";
import type { Busqueda, CambiosDe, ConsultaBase } from "./definir-busqueda";
import { Icon } from "./Icon";
import { useParametros } from "./parametros";
import { SesionCaducada } from "./SesionCaducada";

const n = (x: number) => x.toLocaleString("es-ES");

type Pagina<F> = {
  total: number;
  page: number;
  size: number;
  paginas: number;
  enOtrosEstados: number | null;
  items: F[];
};

type Props<C extends ConsultaBase, O, F> = {
  titulo: string;
  busqueda: Busqueda<C, O>;
  /** La consulta de los valores de los filtros, que dan los iniciales. */
  valores: UseQueryResult<O>;
  opciones: O | undefined;
  inicial: object | undefined;
  /** Su clave en la caché y cómo se pide. */
  clave: string;
  pedir: (peticion: URLSearchParams, signal: AbortSignal) => Promise<Pagina<F>>;
  Tabla: ComponentType<PropsTabla<F>>;
  acciones: (total: number | undefined) => ReactNode;
  avisos?: ReactNode;
  /** Lo que va tras los filtros; `filtrar` cambia los que se le den. */
  trasFiltros?: (filtrar: (cambios: CambiosDe<C>) => void) => ReactNode;
  /** Lo que va entre el recuento y la lista. */
  trasRecuento?: ReactNode;
  /** Lo que se añade al recuento; `enlazar` da un enlace que hace esos cambios. */
  recuento?: (
    consulta: C,
    enlazar: (cambios: CambiosDe<C>, texto: string) => ReactNode,
  ) => { sigue?: string; enlace?: ReactNode };
  /** Lo que un cambio de filtro cambia además. */
  alCambiar?: (cambios: CambiosDe<C>) => CambiosDe<C>;
  caducada: boolean;
};

/** Una búsqueda de no conformidades. Los filtros, el orden y la página están en la dirección. */
export function ListaBusqueda<C extends ConsultaBase, O, F>({
  titulo,
  busqueda,
  valores,
  opciones,
  inicial,
  clave,
  pedir,
  Tabla,
  acciones,
  avisos,
  trasFiltros,
  trasRecuento,
  recuento,
  alCambiar = (cambios) => cambios,
  caducada,
}: Props<C, O, F>) {
  const { params, ultimos, cambiarParams } = useParametros();
  const cuenta = useRef<HTMLParagraphElement>(null);
  const { consulta, invalida } = busqueda.leer(params, inicial);
  const peticion = busqueda.aPeticion((consulta ?? {}) as CambiosDe<C>);
  const cliente = useQueryClient();
  const lista = useQuery({
    queryKey: [clave, peticion.toString()],
    queryFn: ({ signal }) => pedir(peticion, signal),
    enabled: consulta !== undefined,
  });
  // Lo último que se ha visto sigue en pantalla mientras llega lo nuevo, y también si no llega.
  const [visto, setVisto] = useState<Pagina<F>>();
  if (lista.data && lista.data !== visto) setVisto(lista.data);
  const datos = lista.data ?? visto;

  const error = lista.error ?? valores.error;
  const reintentar = () => {
    if (valores.error) void valores.refetch();
    if (lista.error) void lista.refetch();
  };

  const sobre = (base: C | undefined, cambios: CambiosDe<C>) =>
    busqueda.aBusqueda({ ...base, page: 1, ...cambios } as CambiosDe<C>);
  const con = (cambios: CambiosDe<C>) => sobre(consulta, cambios);
  const cambiar = (cambios: CambiosDe<C>, escribiendo = false) =>
    cambiarParams(sobre(busqueda.leer(ultimos(), inicial).consulta, alCambiar(cambios)), {
      replace: escribiendo,
    });
  /** Lo que se ha pulsado puede desaparecer: el foco pasa al recuento. */
  const enfocar = () => cuenta.current?.focus();
  const quitar = (cambios: object) => {
    cambiar(cambios as CambiosDe<C>);
    enfocar();
  };
  /** Un enlace, para poder abrirlo en otra pestaña; al pulsarlo parte, como los filtros, de lo último pedido. */
  const enlazar = (cambios: CambiosDe<C>, texto: string) => (
    <Link
      to={{ search: con(cambios).toString() }}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        quitar(cambios);
      }}
    >
      {texto}
    </Link>
  );
  const SIN_FILTROS = Object.fromEntries(busqueda.claves.map((c) => [c, undefined]));

  const chips = busqueda.claves.flatMap((c) => {
    const valor = consulta?.[c] as string | number | undefined;
    if (!opciones || !valor) return [];
    const texto = `${busqueda.filtros[c].etiqueta}: ${busqueda.textoDe(c, valor, opciones)}`;
    return [{ clave: c, texto }];
  });
  const extra = consulta && recuento?.(consulta, enlazar);
  const primera = datos ? (datos.page - 1) * datos.size : 0;

  return (
    <>
      <div className="ph">
        <h1>{titulo}</h1>
        <div className="acciones">
          {/* Solo vuelve a pedir lo que se ve: el estado y las fechas ya se calculan al leer (D-03). */}
          <button
            type="button"
            className="btn"
            disabled={lista.isFetching}
            onClick={() => void cliente.invalidateQueries({ queryKey: [clave] })}
          >
            Actualizar
          </button>
          {acciones(lista.data?.total)}
        </div>
      </div>
      {caducada || (error instanceof ErrorApi && error.estado === 401) ? (
        <SesionCaducada />
      ) : (
        error && (
          <p className="note red" role="alert">
            <b>
              {error instanceof ErrorApi && error.estado === 503 && error.texto
                ? error.texto
                : "No se han podido cargar las no conformidades."}
            </b>{" "}
            <button type="button" className="btn" onClick={reintentar}>
              Reintentar
            </button>
          </p>
        )
      )}
      {avisos}
      {invalida && (
        <p className="note amb" role="alert">
          La dirección no es válida: se muestran los filtros con los que se empieza.
        </p>
      )}
      {opciones && consulta && (
        <BuscarFiltros
          busqueda={busqueda}
          consulta={consulta}
          opciones={opciones}
          cambiar={cambiar}
        />
      )}
      {opciones && consulta && trasFiltros?.(cambiar)}
      {chips.length > 0 && (
        <ul className="chips" aria-label="Filtros aplicados">
          {chips.map(({ clave: c, texto }) => (
            <li key={c}>
              <button
                type="button"
                aria-label={`Quitar el filtro ${texto}`}
                onClick={() => quitar({ [c]: undefined })}
              >
                {texto}
                <Icon nombre="x" />
              </button>
            </li>
          ))}
          {chips.length > 1 && (
            <li>
              <button type="button" className="todos" onClick={() => quitar(SIN_FILTROS)}>
                Quitar todos
              </button>
            </li>
          )}
        </ul>
      )}
      <p className="cuenta" role="status" ref={cuenta} tabIndex={-1}>
        {lista.data ? (
          <>
            <b>
              {n(lista.data.total)} {lista.data.total === 1 ? "no conformidad" : "no conformidades"}
              {extra?.sigue}
            </b>
            {extra?.enlace && <span> {extra.enlace}</span>}
            {(lista.data.enOtrosEstados ?? 0) > 0 && (
              <span>
                {" "}
                Hay {n(lista.data.enOtrosEstados ?? 0)} más en otros estados.{" "}
                {enlazar({ estado: undefined } as CambiosDe<C>, "Buscar en todos")}
              </span>
            )}
          </>
        ) : (
          !error && !caducada && (datos ? "Buscando…" : "Cargando…")
        )}
      </p>
      {trasRecuento}
      {/* La página de un marcador antiguo puede no existir ya. */}
      {lista.data && lista.data.page > lista.data.paginas && lista.data.total > 0 && (
        <Navigate
          to={{ search: con({ page: lista.data.paginas } as CambiosDe<C>).toString() }}
          replace
        />
      )}
      {datos && consulta && (
        <section
          className={lista.data ? "card resultados" : "card resultados anteriores"}
          aria-label="Resultados"
          aria-busy={lista.isFetching}
        >
          {datos.total > 0 ? (
            <>
              <Tabla
                filas={datos.items}
                sort={consulta.sort}
                dir={consulta.dir}
                alOrdenar={(sort, dir) => cambiar({ sort, dir } as CambiosDe<C>)}
                busqueda={con({ page: consulta.page } as CambiosDe<C>).toString()}
              />
              <nav className="pie" aria-label="Páginas">
                <span>
                  {n(primera + 1)} a {n(primera + datos.items.length)} de {n(datos.total)}
                </span>
                <span className="acciones">
                  <button
                    type="button"
                    className="btn"
                    disabled={consulta.page <= 1}
                    onClick={() => quitar({ page: consulta.page - 1 })}
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={consulta.page >= datos.paginas}
                    onClick={() => quitar({ page: consulta.page + 1 })}
                  >
                    Siguiente
                  </button>
                </span>
              </nav>
            </>
          ) : (
            <div className="vacio">
              <h2>Ninguna no conformidad cumple esos filtros</h2>
              {chips.length > 0 && (
                <>
                  <p>Quite alguno o búsquela en todos los estados.</p>
                  <button type="button" className="btn pri" onClick={() => quitar(SIN_FILTROS)}>
                    Quitar todos los filtros
                  </button>
                </>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
