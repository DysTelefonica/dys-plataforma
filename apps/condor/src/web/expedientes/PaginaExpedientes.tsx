import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router";
import type { Me } from "../../shared/me";
import { ErrorApi, fetchExpedientes, fetchOpcionesSolicitudes } from "../api";
import {
  escribirFiltros,
  type Filtros,
  hayFiltros,
  leerFiltros,
  rutaApi,
} from "../registros/filtros";
import { SesionCaducada } from "../SesionCaducada";
import { numeroDePaginas } from "../solicitudes/filtros";
import { BUSQUEDA } from "./busqueda";
import { FiltrosExpedientes } from "./FiltrosExpedientes";
import { idEnlace, TablaExpedientes } from "./TablaExpedientes";

/** Search of expedientes with PECAL (`frmBuscarExpediente` at 26be0a2). The URL has the filters; the server decides
 * who can read it. */
export function PaginaExpedientes({ me, caducada }: { me: Me; caducada: boolean }) {
  const [params, setParams] = useSearchParams();
  // The record that «Volver a la búsqueda» comes from.
  const abierto = (useLocation().state as { abierto?: unknown } | null)?.abierto;
  const recuento = useRef<HTMLParagraphElement>(null);
  const filtros = leerFiltros(BUSQUEDA, params);
  const ruta = rutaApi(BUSQUEDA, filtros);
  const lista = useQuery({
    queryKey: ["expedientes", ruta],
    queryFn: ({ signal }) => fetchExpedientes(ruta, signal),
    placeholderData: keepPreviousData,
  });
  // The same people as in the filters of the solicitudes, as in the Access.
  const opciones = useQuery({
    queryKey: ["solicitudes-opciones"],
    queryFn: ({ signal }) => fetchOpcionesSolicitudes(signal),
    enabled: me.rol === "administrador",
  });

  const { data, isPlaceholderData: anterior } = lista;
  const cargada = Boolean(data);
  useEffect(() => {
    if (cargada && typeof abierto === "string")
      (document.getElementById(idEnlace(abierto)) ?? recuento.current)?.focus();
  }, [cargada, abierto]);

  const error = lista.error ?? opciones.error;
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  if (estado === 403 && texto) {
    return (
      <>
        <h1>Expedientes con PECAL</h1>
        <p className="note amb" role="alert">
          {texto}
        </p>
      </>
    );
  }

  const aplicar = (nuevos: Filtros) => {
    if (rutaApi(BUSQUEDA, nuevos) === ruta) void lista.refetch();
    // Flushed, so that the next click or key starts from these filters and not from the previous ones.
    else setParams(escribirFiltros(nuevos), { flushSync: true });
  };
  const pagina = Number(filtros.pagina ?? 1);
  const irAPagina = (nueva: number) => {
    aplicar({ ...filtros, pagina: String(nueva) });
    recuento.current?.focus();
  };

  const paginas = numeroDePaginas(data?.total ?? 0);
  if (data && !anterior && pagina > paginas) {
    const ultima = escribirFiltros({ ...filtros, pagina: String(paginas) });
    return <Navigate replace to={{ search: `${ultima}` }} />;
  }

  const reintentar = () => {
    if (lista.error) void lista.refetch();
    if (opciones.error) void opciones.refetch();
  };
  const textoRecuento = () => {
    if (lista.isPending || anterior) return "Buscando expedientes…";
    if (!data) return "";
    if (data.total === 0)
      return `No hay expedientes${hayFiltros(filtros) ? " con estos filtros" : ""}.`;
    const total = data.total.toLocaleString("es-ES");
    const cuantos = `${total} ${data.total === 1 ? "expediente" : "expedientes"}`;
    return paginas > 1 ? `${cuantos} · Página ${pagina} de ${paginas}` : cuantos;
  };

  return (
    <>
      <h1>Expedientes con PECAL</h1>
      {estado === 401
        ? !caducada && <SesionCaducada />
        : error && (
            <p className="note red" role="alert">
              <b>
                {(estado === 503 && texto) ||
                  `No se han podido cargar ${lista.error ? "los expedientes" : "las opciones de los filtros"}.`}
              </b>{" "}
              <button type="button" className="btn" onClick={reintentar}>
                Reintentar
              </button>
            </p>
          )}
      <FiltrosExpedientes
        filtros={filtros}
        opciones={opciones.data}
        cambiar={(cambios) => aplicar({ ...filtros, pagina: "1", ...cambios })}
        quitar={() => aplicar({})}
      />
      <section className="sol-lista" aria-label="Resultados">
        <p ref={recuento} className="sub" role="status" tabIndex={-1}>
          {textoRecuento()}
        </p>
        {data && data.total > 0 && <TablaExpedientes filas={data.filas} ocupada={anterior} />}
        {data && paginas > 1 && (
          <nav className="sol-paginas" aria-label="Páginas">
            <button
              type="button"
              className="btn sm"
              disabled={pagina === 1}
              onClick={() => irAPagina(pagina - 1)}
            >
              Anterior
            </button>
            <button
              type="button"
              className="btn sm"
              disabled={pagina >= paginas}
              onClick={() => irAPagina(pagina + 1)}
            >
              Siguiente
            </button>
          </nav>
        )}
      </section>
    </>
  );
}
