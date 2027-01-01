import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { ErrorApi, fetchOpcionesPeticiones, fetchPeticiones } from "../api";
import { SesionCaducada } from "../SesionCaducada";
import { numeroDePaginas } from "../solicitudes/filtros";
import { FiltrosPeticiones } from "./FiltrosPeticiones";
import {
  avisoDeFechas,
  escribirFiltros,
  type Filtros,
  hayFiltros,
  leerFiltros,
  rutaPeticiones,
} from "./filtros";
import { TablaPeticiones } from "./TablaPeticiones";

/** List of peticiones de sub-suministradores. The URL has the filters. Every role sees all of them. */
export function PaginaPeticiones({ caducada }: { caducada: boolean }) {
  const [params, setParams] = useSearchParams();
  const recuento = useRef<HTMLParagraphElement>(null);
  const [fechasLegibles, setFechasLegibles] = useState(true);
  const filtros = leerFiltros(params);
  const aviso = avisoDeFechas(filtros, fechasLegibles);
  const ruta = rutaPeticiones(filtros);
  const lista = useQuery({
    queryKey: ["peticiones", ruta],
    queryFn: ({ signal }) => fetchPeticiones(ruta, signal),
    placeholderData: keepPreviousData,
    enabled: !aviso,
  });
  const opciones = useQuery({
    queryKey: ["peticiones-opciones"],
    queryFn: ({ signal }) => fetchOpcionesPeticiones(signal),
  });

  const aplicar = (nuevos: Filtros) => {
    if (rutaPeticiones(nuevos) !== ruta) {
      // Flushed, so that the next click or key starts from these filters and not from the previous ones.
      setParams(escribirFiltros(nuevos), { flushSync: true });
    } else if (!aviso) void lista.refetch();
  };
  const cambiar = (cambios: Partial<Filtros>) => aplicar({ ...filtros, pagina: 1, ...cambios });
  const irAPagina = (pagina: number) => {
    cambiar({ pagina });
    recuento.current?.focus();
  };

  // With wrong dates there is no list: the previous one would not match what the filters say.
  const data = aviso ? undefined : lista.data;
  const anterior = lista.isPlaceholderData;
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
    if (aviso) return "Corrija las fechas para ver las peticiones.";
    if (lista.isPending || anterior) return "Buscando peticiones…";
    if (!data) return "";
    if (data.total === 0) {
      return hayFiltros(filtros) ? "No hay peticiones con estos filtros." : "No hay peticiones.";
    }
    const total = data.total.toLocaleString("es-ES");
    const cuantas = `${total} ${data.total === 1 ? "petición" : "peticiones"}`;
    return paginas > 1 ? `${cuantas} · Página ${filtros.pagina} de ${paginas}` : cuantas;
  };

  return (
    <>
      <h1>Peticiones de sub-suministradores</h1>
      {estado === 401
        ? !caducada && <SesionCaducada />
        : error && (
            <p className="note red" role="alert">
              <b>
                {(estado === 503 && texto) ||
                  `No se han podido cargar ${lista.error ? "las peticiones" : "las opciones de los filtros"}.`}
              </b>{" "}
              <button type="button" className="btn" onClick={reintentar}>
                Reintentar
              </button>
            </p>
          )}
      <div className="sol-columnas">
        <FiltrosPeticiones
          filtros={filtros}
          opciones={opciones.data}
          aviso={aviso}
          alLeerFechas={setFechasLegibles}
          cambiar={cambiar}
          quitar={() => aplicar(leerFiltros(new URLSearchParams()))}
        />
        <section className="sol-lista" aria-label="Resultados">
          <p ref={recuento} className="sub" role="status" tabIndex={-1}>
            {textoRecuento()}
          </p>
          {data && data.total > 0 && <TablaPeticiones filas={data.filas} ocupada={anterior} />}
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
