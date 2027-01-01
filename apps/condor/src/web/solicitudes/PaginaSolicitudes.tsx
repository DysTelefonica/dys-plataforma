import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Navigate, useParams, useSearchParams } from "react-router";
import type { Me } from "../../shared/me";
import { ErrorApi, fetchOpcionesSolicitudes, fetchSolicitudes } from "../api";
import { Descargar } from "../Descargar";
import { SesionCaducada } from "../SesionCaducada";
import { FichaSolicitud } from "./FichaSolicitud";
import { FiltrosSolicitudes } from "./FiltrosSolicitudes";
import {
  escribirFiltros,
  type Filtros,
  leerFiltros,
  numeroDeFiltros,
  numeroDePaginas,
  rutaExcelSolicitudes,
  rutaSolicitudes,
} from "./filtros";
import { idEnlace, TablaSolicitudes } from "./TablaSolicitudes";

/** List of solicitudes and, beside it or in its place, the open one. The URL has the filters and its number. */
export function PaginaSolicitudes({ me, caducada }: { me: Me; caducada: boolean }) {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const recuento = useRef<HTMLParagraphElement>(null);
  const abierta = useRef<string>(undefined);
  const cliente = useQueryClient();
  const filtros = leerFiltros(params, me.rol);
  const consulta = escribirFiltros(filtros).toString();
  const ruta = rutaSolicitudes(filtros);
  const excel = rutaExcelSolicitudes(filtros);
  const lista = useQuery({
    queryKey: ["solicitudes", ruta],
    queryFn: ({ signal }) => fetchSolicitudes(ruta, signal),
    placeholderData: keepPreviousData,
  });
  const opciones = useQuery({
    queryKey: ["solicitudes-opciones"],
    queryFn: ({ signal }) => fetchOpcionesSolicitudes(signal),
    enabled: me.rol !== "tecnico",
  });

  useEffect(() => {
    const anterior = abierta.current;
    abierta.current = id;
    // Opening turns the table into cards, which moves the row; closing gives it back the focus.
    if (id) document.getElementById(idEnlace(id))?.scrollIntoView({ block: "nearest" });
    else if (anterior) (document.getElementById(idEnlace(anterior)) ?? recuento.current)?.focus();
  }, [id]);

  /** Together with the number of pending tasks of the menu, so that both say the same. */
  const recargar = () => void cliente.invalidateQueries({ queryKey: ["solicitudes"] });
  const aplicar = (nuevos: Filtros) => {
    if (rutaSolicitudes(nuevos) === ruta) recargar();
    // Flushed, so that the next click or key starts from these filters and not from the previous ones.
    else setParams(escribirFiltros(nuevos), { flushSync: true });
  };
  const cambiar = (cambios: Partial<Filtros>) => aplicar({ ...filtros, pagina: 1, ...cambios });
  const irAPagina = (pagina: number) => {
    cambiar({ pagina });
    recuento.current?.focus();
  };

  const { data, isPlaceholderData: anterior } = lista;
  const paginas = numeroDePaginas(data?.total ?? 0);
  if (data && !anterior && filtros.pagina > paginas) {
    return (
      <Navigate replace to={{ search: `${escribirFiltros({ ...filtros, pagina: paginas })}` }} />
    );
  }

  const error = lista.error ?? opciones.error;
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  const reintentar = () => {
    if (lista.error) recargar();
    if (opciones.error) void opciones.refetch();
  };
  const textoRecuento = () => {
    if (lista.isPending || anterior) return "Buscando solicitudes…";
    if (!data) return "";
    if (data.total === 0) {
      return numeroDeFiltros(filtros) > 0
        ? "No hay solicitudes con estos filtros."
        : "No hay solicitudes.";
    }
    const total = data.total.toLocaleString("es-ES");
    const cuantas = `${total} ${data.total === 1 ? "solicitud" : "solicitudes"}`;
    return paginas > 1 ? `${cuantas} · Página ${filtros.pagina} de ${paginas}` : cuantas;
  };

  return (
    <>
      <h1>{me.rol === "tecnico" ? "Mis solicitudes" : "Solicitudes"}</h1>
      {estado === 401
        ? !caducada && <SesionCaducada />
        : error && (
            <p className="note red" role="alert">
              <b>
                {(estado === 503 && texto) ||
                  `No se han podido cargar ${lista.error ? "las solicitudes" : "las opciones de los filtros"}.`}
              </b>{" "}
              <button type="button" className="btn" onClick={reintentar}>
                Reintentar
              </button>
            </p>
          )}
      <div className={id ? "sol-columnas con-ficha" : "sol-columnas"}>
        <FiltrosSolicitudes
          filtros={filtros}
          rol={me.rol}
          opciones={opciones.data}
          plegables={id !== undefined}
          cambiar={cambiar}
          quitar={() => aplicar(leerFiltros(new URLSearchParams(), me.rol))}
        />
        <section className="sol-lista" aria-label="Resultados">
          <p ref={recuento} className="sub" role="status" tabIndex={-1}>
            {textoRecuento()}
          </p>
          <div>
            {/* A notice is only about the filters it was asked with. */}
            <Descargar key={excel} ruta={excel} disabled={!data?.total}>
              Exportar a Excel
            </Descargar>
          </div>
          {data && data.total > 0 && (
            <TablaSolicitudes
              filas={data.filas}
              ocupada={anterior}
              consulta={consulta}
              abierta={id}
            />
          )}
          {data && paginas > 1 && (
            <nav className="sol-paginas" aria-label="Páginas">
              <button
                type="button"
                className="btn sm"
                disabled={filtros.pagina === 1}
                onClick={() => irAPagina(filtros.pagina - 1)}
              >
                Anterior
              </button>
              <button
                type="button"
                className="btn sm"
                disabled={filtros.pagina >= paginas}
                onClick={() => irAPagina(filtros.pagina + 1)}
              >
                Siguiente
              </button>
            </nav>
          )}
        </section>
        {id && (
          <FichaSolicitud
            id={id}
            lista={{ pathname: "/solicitudes", search: consulta }}
            caducada={caducada || estado === 401}
          />
        )}
      </div>
    </>
  );
}
