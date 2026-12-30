import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import {
  BANDEJAS,
  type BandejaSolicitud,
  type ConsultaSolicitudes,
  MAX_POR_PAGINA,
  POR_PAGINA_DEFECTO,
  TIPOS_SOLICITUD,
  type TipoSolicitud,
} from "../shared/solicitudes";
import {
  descargarExcel,
  ErrorApi,
  fetchEstados,
  fetchSolicitud,
  fetchSolicitudes,
  rutaExportarSolicitudes,
} from "./api";
import { ListaSolicitudes } from "./solicitudes/ListaSolicitudes";
import { PanelVistaPrevia } from "./solicitudes/PanelVistaPrevia";
import { RailFiltros } from "./solicitudes/RailFiltros";

const BANDEJAS_VALIDAS = new Set<string>(BANDEJAS);

function leerFiltros(params: URLSearchParams): ConsultaSolicitudes {
  const tiposCrudos = params.get("tipos");
  const tipos = tiposCrudos
    ? ([...new Set(tiposCrudos.split(","))].filter((t): t is TipoSolicitud =>
        (TIPOS_SOLICITUD as readonly string[]).includes(t),
      ) as TipoSolicitud[])
    : undefined;

  const estadoCrudo = Number(params.get("estado") ?? "");
  const estado =
    Number.isInteger(estadoCrudo) && estadoCrudo >= 1 && estadoCrudo <= 9 ? estadoCrudo : undefined;

  const bandejaCruda = params.get("bandeja") ?? "pendientes";
  const bandeja = (
    BANDEJAS_VALIDAS.has(bandejaCruda) ? bandejaCruda : "pendientes"
  ) as BandejaSolicitud;

  const paginaCruda = Number(params.get("pagina") ?? "1");
  const pagina = Number.isInteger(paginaCruda) && paginaCruda >= 1 ? paginaCruda : 1;

  const porPaginaCrudo = Number(params.get("porPagina") ?? String(POR_PAGINA_DEFECTO));
  const porPagina =
    Number.isInteger(porPaginaCrudo) && porPaginaCrudo >= 1 && porPaginaCrudo <= MAX_POR_PAGINA
      ? porPaginaCrudo
      : POR_PAGINA_DEFECTO;

  return {
    q: params.get("q")?.trim() || undefined,
    tipos: tipos && tipos.length > 0 ? tipos : undefined,
    estado,
    bandeja,
    soloAbiertas: params.get("soloAbiertas") === "1",
    pagina,
    porPagina,
  };
}

function mensajeError(error: unknown): string {
  if (error instanceof ErrorApi && error.texto) return error.texto;
  return "No se ha podido completar la consulta. Inténtelo de nuevo.";
}

/** Master-detail solicitudes browser: filter rail, result list and read-only preview pane. */
export function PaginaSolicitudes({ me }: { me: Me }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const filtros = useMemo(() => leerFiltros(searchParams), [searchParams]);
  const seleccion = useMemo(() => {
    const id = Number(searchParams.get("sel") ?? "");
    return Number.isInteger(id) && id > 0 ? id : null;
  }, [searchParams]);
  const [panelCerrado, setPanelCerrado] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [errorExportacion, setErrorExportacion] = useState<string | null>(null);

  const estadosQuery = useQuery({
    queryKey: ["estados"],
    queryFn: ({ signal }) => fetchEstados(signal),
    staleTime: 5 * 60_000,
  });

  const solicitudesQuery = useQuery({
    queryKey: ["solicitudes", filtros],
    queryFn: ({ signal }) => fetchSolicitudes(filtros, signal),
    placeholderData: keepPreviousData,
  });

  const detalleQuery = useQuery({
    queryKey: ["solicitud", seleccion],
    queryFn: ({ signal }) => fetchSolicitud(seleccion as number, signal),
    enabled: seleccion !== null,
  });

  useEffect(() => {
    const filas = solicitudesQuery.data?.filas;
    if (!filas) return;
    const primera = filas[0];
    if (!primera) {
      if (seleccion !== null) setSearchParams(quitarSeleccion(searchParams), { replace: true });
      return;
    }
    if (panelCerrado && seleccion === null) return;
    const actualEnLista = seleccion !== null && filas.some((f) => f.id === seleccion);
    if (!actualEnLista) {
      setSearchParams(anteriorConSeleccion(searchParams, primera.id), { replace: true });
    }
  }, [panelCerrado, seleccion, solicitudesQuery.data, searchParams, setSearchParams]);

  const aplicar = (cambios: Partial<ConsultaSolicitudes>, conservarSeleccion = true) => {
    const siguientes: ConsultaSolicitudes = { ...filtros, ...cambios };
    const params = new URLSearchParams();
    if (siguientes.q) params.set("q", siguientes.q);
    if (siguientes.tipos && siguientes.tipos.length > 0)
      params.set("tipos", siguientes.tipos.join(","));
    if (siguientes.estado !== undefined) params.set("estado", String(siguientes.estado));
    if (siguientes.bandeja !== "pendientes") params.set("bandeja", siguientes.bandeja);
    if (siguientes.soloAbiertas) params.set("soloAbiertas", "1");
    if (siguientes.pagina > 1) params.set("pagina", String(siguientes.pagina));
    if (siguientes.porPagina !== POR_PAGINA_DEFECTO)
      params.set("porPagina", String(siguientes.porPagina));
    if (conservarSeleccion && seleccion !== null) params.set("sel", String(seleccion));
    setSearchParams(params);
  };

  const limpiar = () => {
    setPanelCerrado(false);
    setErrorExportacion(null);
    setSearchParams(new URLSearchParams());
  };

  const alternarTipo = (tipo: TipoSolicitud) => {
    const actuales = filtros.tipos ?? [];
    const siguientes = actuales.includes(tipo)
      ? actuales.filter((t) => t !== tipo)
      : [...actuales, tipo];
    aplicar({ tipos: siguientes.length > 0 ? siguientes : undefined, pagina: 1 });
  };

  const exportar = async () => {
    setErrorExportacion(null);
    setExportando(true);
    try {
      await descargarExcel(rutaExportarSolicitudes(filtros), "solicitudes-condor.xlsx");
    } catch (error) {
      setErrorExportacion(mensajeError(error));
    } finally {
      setExportando(false);
    }
  };

  const respuesta = solicitudesQuery.data;
  const contadores = respuesta?.contadores;
  const errorConsulta = solicitudesQuery.error ?? estadosQuery.error;

  return (
    <div className="sol-pagina">
      <header className="sol-cabecera">
        <div>
          <h1>Solicitudes</h1>
          <p className="intro">
            {me.rol === "tecnico"
              ? "Consulte las solicitudes de los expedientes en los que figura como responsable y su estado en el flujo."
              : "Consulte todas las solicitudes de Condor, su estado en el flujo y la vista previa de cada una."}
          </p>
        </div>
        <div className="sol-cabecera-acciones">
          <button
            type="button"
            className="btn"
            onClick={() => void exportar()}
            disabled={exportando || !respuesta || respuesta.total === 0}
          >
            {exportando ? "Exportando…" : "Exportar Excel"}
          </button>
        </div>
      </header>

      {errorConsulta && (
        <p className="note red" role="alert">
          {mensajeError(errorConsulta)}
        </p>
      )}
      {errorExportacion && (
        <p className="note amb" role="alert">
          {errorExportacion}
        </p>
      )}

      <div className={seleccion !== null ? "sol-split con-detalle" : "sol-split"}>
        <RailFiltros
          filtros={filtros}
          contadores={contadores}
          estados={estadosQuery.data?.estados ?? []}
          onBuscar={(q) => aplicar({ q: q.trim() || undefined, pagina: 1 })}
          onAlternarTipo={alternarTipo}
          onCambiarEstado={(estado) => aplicar({ estado, pagina: 1 })}
          onCambiarBandeja={(bandeja) => aplicar({ bandeja, pagina: 1 })}
          onAlternarSoloAbiertas={(soloAbiertas) => aplicar({ soloAbiertas, pagina: 1 })}
          onLimpiar={limpiar}
        />

        <ListaSolicitudes
          respuesta={respuesta}
          cargando={solicitudesQuery.isFetching}
          seleccion={seleccion}
          onSeleccionar={(id) => {
            setPanelCerrado(false);
            setSearchParams(anteriorConSeleccion(searchParams, id));
          }}
          onCambiarPagina={(pagina) => aplicar({ pagina })}
          onLimpiar={limpiar}
        />

        {seleccion !== null && (
          <PanelVistaPrevia
            detalle={detalleQuery.data}
            cargando={detalleQuery.isFetching}
            error={detalleQuery.error ? mensajeError(detalleQuery.error) : undefined}
            estados={estadosQuery.data?.estados ?? []}
            onCerrar={() => {
              setPanelCerrado(true);
              setSearchParams(quitarSeleccion(searchParams));
            }}
          />
        )}
      </div>
    </div>
  );
}

function anteriorConSeleccion(params: URLSearchParams, id: number): URLSearchParams {
  const siguientes = new URLSearchParams(params);
  siguientes.set("sel", String(id));
  return siguientes;
}

function quitarSeleccion(params: URLSearchParams): URLSearchParams {
  const siguientes = new URLSearchParams(params);
  siguientes.delete("sel");
  return siguientes;
}
