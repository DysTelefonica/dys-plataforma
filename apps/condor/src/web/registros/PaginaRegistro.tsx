import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import type { Me } from "../../shared/me";
import { ErrorApi, pedir } from "../api";
import { Pendientes } from "../pendientes/Pendientes";
import { SesionCaducada } from "../SesionCaducada";
import { numeroDePaginas } from "../solicitudes/filtros";
import { DetalleRegistro } from "./DetalleRegistro";
import type { Linea, Registro } from "./definiciones";
import { FiltrosRegistro } from "./FiltrosRegistro";
import {
  avisoDe,
  escribirFiltros,
  type Filtros,
  hayFiltros,
  leerFiltros,
  rutaApi,
} from "./filtros";
import { TablaRegistro } from "./TablaRegistro";

type Props<Fila extends Linea> = {
  registro: Registro<Fila>;
  rol: Me["rol"];
  /** Somebody already says that the session expired. */
  caducada: boolean;
};

/** One of the two logs of the Administrador. The URL has the filters; the server decides who can read it. */
export function PaginaRegistro<Fila extends Linea>({ registro, rol, caducada }: Props<Fila>) {
  const { titulo, singular, plural, texto: campoTexto } = registro;
  const [params, setParams] = useSearchParams();
  const recuento = useRef<HTMLParagraphElement>(null);
  const filtros = leerFiltros(registro, params);
  const aviso = avisoDe(registro, filtros);
  const ruta = rutaApi(registro, filtros);
  const [abierta, setAbierta] = useState<{ fila: Fila; ruta: string }>();
  const lista = useQuery({
    queryKey: ["registro", ruta],
    queryFn: ({ signal }) => pedir(ruta, registro.respuesta, signal),
    placeholderData: keepPreviousData,
    enabled: !aviso,
  });
  const opciones = useQuery({
    queryKey: ["registro-opciones", registro.ruta],
    queryFn: ({ signal }) => pedir(`/api${registro.ruta}/opciones`, registro.opciones, signal),
  });

  const error = lista.error ?? opciones.error;
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  if (estado === 403 && texto) {
    return (
      <>
        <h1>{titulo}</h1>
        <p className="note amb" role="alert">
          {texto}
        </p>
      </>
    );
  }

  const aplicar = (nuevos: Filtros) => {
    if (rutaApi(registro, nuevos) !== ruta) {
      // Flushed, so that the next click or key starts from these filters and not from the previous ones.
      setParams(escribirFiltros(nuevos), { flushSync: true });
    } else if (!aviso) void lista.refetch();
  };
  const cambiar = (cambios: Filtros) => aplicar({ ...filtros, pagina: "1", ...cambios });
  const pagina = Number(filtros.pagina ?? 1);
  const irAPagina = (nueva: number) => {
    aplicar({ ...filtros, pagina: String(nueva) });
    recuento.current?.focus();
  };

  // With a wrong number there is no list: the previous one would not match what the filters say.
  const data = aviso ? undefined : lista.data;
  const anterior = lista.isPlaceholderData;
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
    if (aviso) return `Corrija el filtro «${campoTexto.etiqueta}» para ver los ${plural}.`;
    if (lista.isPending || anterior) return `Buscando ${plural}…`;
    if (!data) return "";
    if (data.total === 0)
      return `No hay ${plural}${hayFiltros(filtros) ? " con estos filtros" : ""}.`;
    const cuantos = `${data.total.toLocaleString("es-ES")} ${data.total === 1 ? singular : plural}`;
    return paginas > 1 ? `${cuantos} · Página ${pagina} de ${paginas}` : cuantos;
  };

  return (
    <>
      <h1>{titulo}</h1>
      {estado === 401
        ? !caducada && <SesionCaducada />
        : error && (
            <p className="note red" role="alert">
              <b>
                {(estado === 503 && texto) ||
                  `No se han podido cargar ${lista.error ? `los ${plural}` : "las opciones de los filtros"}.`}
              </b>{" "}
              <button type="button" className="btn" onClick={reintentar}>
                Reintentar
              </button>
            </p>
          )}
      <FiltrosRegistro
        registro={registro}
        filtros={filtros}
        opciones={opciones.data}
        aviso={aviso}
        cambiar={cambiar}
        quitar={() => aplicar({})}
      />
      <section className="sol-lista" aria-label="Resultados">
        <p ref={recuento} className="sub" role="status" tabIndex={-1}>
          {textoRecuento()}
        </p>
        {data && data.total > 0 && (
          <TablaRegistro
            registro={registro}
            filas={data.filas}
            ocupada={anterior}
            abrir={(fila) => setAbierta({ fila, ruta })}
          />
        )}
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
      <section>
        <h2>Sin pulsar nada</h2>
        <Pendientes etiqueta="Anotaciones automáticas" lugar={registro.pendientes} rol={rol} />
      </section>
      {/* Going back or forward leaves the list that it was opened from. */}
      {abierta?.ruta === ruta && (
        <DetalleRegistro
          registro={registro}
          fila={abierta.fila}
          alCerrar={() => setAbierta(undefined)}
        />
      )}
    </>
  );
}
