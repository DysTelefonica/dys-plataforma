import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import type { PaginaNc } from "../shared/nc-proyecto";
import { ErrorApi, fetchExcelNc, fetchNcProyecto, fetchOpcionesNc } from "./api";
import { BuscarFiltros } from "./BuscarFiltros";
import { BuscarTabla } from "./BuscarTabla";
import { descargar } from "./descarga";
import {
  aBusqueda,
  aPeticion,
  type Cambios,
  CLAVES,
  conmigo,
  FILTROS,
  leerBusqueda,
  textoDe,
} from "./filtros-nc";
import { Icon } from "./Icon";
import { Proximamente } from "./Proximamente";
import { SesionCaducada } from "./SesionCaducada";

const n = (x: number) => x.toLocaleString("es-ES");

/** «Buscar no conformidad» de proyecto. Los filtros, el orden y la página están en la dirección. */
export function Buscar({ me, caducada }: { me: Me; caducada: boolean }) {
  const [params, setParams] = useSearchParams();
  const cuenta = useRef<HTMLParagraphElement>(null);

  const valores = useQuery({
    queryKey: ["opciones-nc"],
    queryFn: ({ signal }) => fetchOpcionesNc(signal),
  });
  const opciones = valores.data && conmigo(valores.data, me.nombre);
  const { consulta, invalida } = leerBusqueda(params, opciones?.inicial);
  const peticion = aPeticion(consulta ?? {});
  const lista = useQuery({
    queryKey: ["nc-proyecto", peticion.toString()],
    queryFn: ({ signal }) => fetchNcProyecto(peticion, signal),
    enabled: consulta !== undefined,
  });
  // Todas las del resultado, no solo la página que se ve.
  const excel = useMutation({
    mutationFn: () => fetchExcelNc(aPeticion({ ...consulta, page: undefined, size: undefined })),
    onSuccess: ({ blob, nombre }) => descargar(blob, nombre),
  });
  const errorExcel = excel.error instanceof ErrorApi ? excel.error : undefined;
  // Lo último que se ha visto sigue en pantalla mientras llega lo nuevo, y también si no llega.
  const [visto, setVisto] = useState<PaginaNc>();
  if (lista.data && lista.data !== visto) setVisto(lista.data);
  const datos = lista.data ?? visto;

  const error = lista.error ?? valores.error;
  const reintentar = () => {
    if (valores.error) void valores.refetch();
    if (lista.error) void lista.refetch();
  };

  const con = (cambios: Cambios) => aBusqueda({ ...consulta, page: 1, ...cambios });
  const cambiar = (cambios: Cambios, escribiendo = false) =>
    setParams(con(cambios), { replace: escribiendo });
  /** Lo que se ha pulsado puede desaparecer: el foco pasa al recuento. */
  const enfocar = () => cuenta.current?.focus();
  const quitar = (cambios: Cambios) => {
    cambiar(cambios);
    enfocar();
  };
  const SIN_FILTROS = Object.fromEntries(CLAVES.map((clave) => [clave, undefined]));

  const chips = CLAVES.flatMap((clave) => {
    const valor = consulta?.[clave];
    if (!opciones || !valor) return [];
    return [{ clave, texto: `${FILTROS[clave].etiqueta}: ${textoDe(clave, valor, opciones)}` }];
  });
  const propias = consulta?.jefe !== undefined && consulta.jefe === opciones?.inicial.jefe;
  const primera = datos ? (datos.page - 1) * datos.size : 0;

  return (
    <>
      <div className="ph">
        <h1>No conformidades de proyecto</h1>
        <div className="acciones">
          <button
            type="button"
            className="btn"
            disabled={excel.isPending || !lista.data?.total}
            onClick={() => excel.mutate()}
          >
            <Icon nombre="file" />
            {excel.isPending ? "Exportando…" : "Exportar a Excel"}
          </button>
          <Proximamente texto="Informe Word" icono="file" />
          {me.rol !== "tecnico" && <Proximamente texto="Nueva" icono="plus" />}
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
      {errorExcel?.estado === 401 ? (
        <SesionCaducada />
      ) : (
        excel.error && (
          <p className="note red" role="alert">
            <b>
              {errorExcel?.estado === 400 && errorExcel.texto
                ? errorExcel.texto
                : "No se ha podido exportar. Vuelva a intentarlo."}
            </b>
          </p>
        )
      )}
      {invalida && (
        <p className="note amb" role="alert">
          La dirección no es válida: se muestran los filtros con los que se empieza.
        </p>
      )}
      {opciones && consulta && (
        <BuscarFiltros consulta={consulta} opciones={opciones} cambiar={cambiar} />
      )}
      {chips.length > 0 && (
        <ul className="chips" aria-label="Filtros aplicados">
          {chips.map(({ clave, texto }) => (
            <li key={clave}>
              <button
                type="button"
                aria-label={`Quitar el filtro ${texto}`}
                onClick={() => quitar({ [clave]: undefined })}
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
              {propias && " en las que usted es jefe de proyecto"}
            </b>
            {propias && (
              <span>
                {" "}
                <Link to={{ search: con({ jefe: undefined }).toString() }} onClick={enfocar}>
                  Ver las de todos
                </Link>
              </span>
            )}
            {(lista.data.enOtrosEstados ?? 0) > 0 && (
              <span>
                {" "}
                Hay {n(lista.data.enOtrosEstados ?? 0)} más en otros estados.{" "}
                <Link to={{ search: con({ estado: undefined }).toString() }} onClick={enfocar}>
                  Buscar en todos
                </Link>
              </span>
            )}
          </>
        ) : (
          !error && !caducada && (datos ? "Buscando…" : "Cargando…")
        )}
      </p>
      {/* La página de un marcador antiguo puede no existir ya. */}
      {lista.data && lista.data.page > lista.data.paginas && lista.data.total > 0 && (
        <Navigate to={{ search: con({ page: lista.data.paginas }).toString() }} replace />
      )}
      {datos && consulta && (
        <section
          className={lista.data ? "card resultados" : "card resultados anteriores"}
          aria-label="Resultados"
          aria-busy={lista.isFetching}
        >
          {datos.total > 0 ? (
            <>
              <BuscarTabla
                filas={datos.items}
                sort={consulta.sort}
                dir={consulta.dir}
                alOrdenar={(sort, dir) => cambiar({ sort, dir })}
                busqueda={con({ page: consulta.page }).toString()}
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
