import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { Navigate, useSearchParams } from "react-router";
import type { Me } from "../../shared/me";
import { ErrorApi, fetchOpcionesSolicitudes, fetchSolicitudes } from "../api";
import { SesionCaducada } from "../SesionCaducada";
import { FiltrosSolicitudes } from "./FiltrosSolicitudes";
import {
  escribirFiltros,
  type Filtros,
  hayFiltros,
  leerFiltros,
  numeroDePaginas,
  rutaSolicitudes,
} from "./filtros";
import { TablaSolicitudes } from "./TablaSolicitudes";

/** List of solicitudes with its filters, which live in the URL. */
export function PaginaSolicitudes({ me, caducada }: { me: Me; caducada: boolean }) {
  const [params, setParams] = useSearchParams();
  const recuento = useRef<HTMLParagraphElement>(null);
  const filtros = leerFiltros(params, me.rol);
  const ruta = rutaSolicitudes(filtros);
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

  const aplicar = (nuevos: Filtros) => {
    if (rutaSolicitudes(nuevos) === ruta) void lista.refetch();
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
    if (lista.error) void lista.refetch();
    if (opciones.error) void opciones.refetch();
  };
  const textoRecuento = () => {
    if (lista.isPending || anterior) return "Buscando solicitudes…";
    if (!data) return "";
    if (data.total === 0) {
      return hayFiltros(filtros) ? "No hay solicitudes con estos filtros." : "No hay solicitudes.";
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
      <div className="sol-columnas">
        <FiltrosSolicitudes
          filtros={filtros}
          rol={me.rol}
          opciones={opciones.data}
          cambiar={cambiar}
          quitar={() => aplicar(leerFiltros(new URLSearchParams(), me.rol))}
        />
        <section className="sol-lista" aria-label="Resultados">
          <p ref={recuento} className="sub" role="status" tabIndex={-1}>
            {textoRecuento()}
          </p>
          {data && data.total > 0 && <TablaSolicitudes filas={data.filas} ocupada={anterior} />}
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
      </div>
    </>
  );
}
