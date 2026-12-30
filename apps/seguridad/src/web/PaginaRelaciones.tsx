import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { POR_PAGINA_DEFECTO } from "../shared/buscador";
import type { Me } from "../shared/me";
import {
  type ConsultaRelaciones,
  construirQueryRelaciones,
  type FilaRegistroRelacionado,
} from "../shared/relaciones";
import { esIdTipoValido } from "../shared/tipos";
import {
  descargarExcel,
  ErrorApi,
  fetchDetalleRelaciones,
  fetchRelaciones,
  fetchTipos,
  rutaExportarRelaciones,
  rutaExportarRelacionesDetalle,
} from "./api";
import { etiquetasJuridicas, formatearFecha } from "./buscador/formato";
import { Icon } from "./Icon";
import {
  BarraFiltrosRelaciones,
  type BorradorRelaciones,
} from "./relaciones/BarraFiltrosRelaciones";
import { PanelDetalleRelaciones } from "./relaciones/PanelDetalleRelaciones";

function leerFiltrosRelacionesDeUrl(params: URLSearchParams): ConsultaRelaciones {
  const tipoCrudo = params.get("tipo");
  const tipoNum = tipoCrudo && /^\d+$/.test(tipoCrudo) ? Number(tipoCrudo) : undefined;
  const tipo = tipoNum !== undefined && esIdTipoValido(tipoNum) ? tipoNum : undefined;

  const paginaCruda = Number(params.get("pagina") ?? "1");
  const pagina = Number.isInteger(paginaCruda) && paginaCruda >= 1 ? paginaCruda : 1;

  const porPaginaCruda = Number(params.get("porPagina") ?? String(POR_PAGINA_DEFECTO));
  const porPagina =
    Number.isInteger(porPaginaCruda) && porPaginaCruda >= 1 && porPaginaCruda <= 100
      ? porPaginaCruda
      : POR_PAGINA_DEFECTO;

  return {
    tipo,
    q: params.get("q")?.trim() || undefined,
    tde: params.get("tde") === "1",
    tme: params.get("tme") === "1",
    tsol: params.get("tsol") === "1",
    tis: params.get("tis") === "1",
    pagina,
    porPagina,
  };
}

function aBorrador(filtros: ConsultaRelaciones): BorradorRelaciones {
  return {
    tipo: filtros.tipo,
    q: filtros.q ?? "",
    tde: filtros.tde,
    tme: filtros.tme,
    tsol: filtros.tsol,
    tis: filtros.tis,
  };
}

function mensajeError(error: unknown): string {
  if (error instanceof ErrorApi && error.texto) return error.texto;
  return "No se ha podido completar la operación. Inténtelo de nuevo.";
}

/** Related Records Overview (`SEG-014`): Option A Split View with master list and right detail panel. */
export function PaginaRelaciones({ me }: { me: Me }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const filtros = useMemo(() => leerFiltrosRelacionesDeUrl(searchParams), [searchParams]);

  const [borrador, setBorrador] = useState<BorradorRelaciones>(() => aBorrador(filtros));
  const [seleccion, setSeleccion] = useState<{ idTipo: number; id: number } | null>(null);
  const [exportandoLista, setExportandoLista] = useState(false);
  const [exportandoDetalle, setExportandoDetalle] = useState(false);
  const [errorExportacion, setErrorExportacion] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    setBorrador(aBorrador(filtros));
  }, [filtros]);

  const tiposQuery = useQuery({
    queryKey: ["tipos"],
    queryFn: ({ signal }) => fetchTipos(signal),
    staleTime: 5 * 60_000,
  });

  const relacionesQuery = useQuery({
    queryKey: ["relaciones", filtros],
    queryFn: ({ signal }) => fetchRelaciones(filtros, signal),
    placeholderData: keepPreviousData,
  });

  const detalleQuery = useQuery({
    queryKey: ["relaciones-detalle", seleccion?.idTipo, seleccion?.id],
    queryFn: ({ signal }) =>
      fetchDetalleRelaciones(seleccion?.idTipo as number, seleccion?.id as number, signal),
    enabled: seleccion !== null,
  });

  const aplicarFiltros = (siguientes: ConsultaRelaciones) => {
    setErrorExportacion(null);
    setSearchParams(construirQueryRelaciones(siguientes, true));
  };

  const alBuscar = () => {
    aplicarFiltros({
      tipo: borrador.tipo,
      q: borrador.q.trim() || undefined,
      tde: borrador.tde,
      tme: borrador.tme,
      tsol: borrador.tsol,
      tis: borrador.tis,
      pagina: 1,
      porPagina: filtros.porPagina,
    });
  };

  const alSeleccionarTipo = (idTipo: number | undefined) => {
    const siguiente: BorradorRelaciones = { ...borrador, tipo: idTipo };
    setBorrador(siguiente);
    aplicarFiltros({
      tipo: idTipo,
      q: siguiente.q.trim() || undefined,
      tde: siguiente.tde,
      tme: siguiente.tme,
      tsol: siguiente.tsol,
      tis: siguiente.tis,
      pagina: 1,
      porPagina: filtros.porPagina,
    });
  };

  const alLimpiar = () => {
    setErrorExportacion(null);
    setSeleccion(null);
    const vacio: ConsultaRelaciones = {
      tipo: undefined,
      q: undefined,
      tde: false,
      tme: false,
      tsol: false,
      tis: false,
      pagina: 1,
      porPagina: filtros.porPagina,
    };
    setBorrador(aBorrador(vacio));
    aplicarFiltros(vacio);
  };

  const alExportarLista = async () => {
    setErrorExportacion(null);
    setExportandoLista(true);
    try {
      await descargarExcel(rutaExportarRelaciones(filtros), "registros-relacionados.xlsx");
    } catch (error) {
      setErrorExportacion(mensajeError(error));
    } finally {
      setExportandoLista(false);
    }
  };

  const alExportarDetalle = async () => {
    if (!seleccion) return;
    setErrorExportacion(null);
    setExportandoDetalle(true);
    try {
      await descargarExcel(
        rutaExportarRelacionesDetalle(seleccion.idTipo, seleccion.id),
        `relacionados-${seleccion.idTipo}-${seleccion.id}.xlsx`,
      );
    } catch (error) {
      setErrorExportacion(mensajeError(error));
    } finally {
      setExportandoDetalle(false);
    }
  };

  const respuesta = relacionesQuery.data;
  const total = respuesta?.total ?? 0;
  const pagina = respuesta?.pagina ?? 1;
  const totalPaginas = Math.max(1, Math.ceil(total / filtros.porPagina));
  const filas: readonly FilaRegistroRelacionado[] = respuesta?.filas ?? [];
  const errorConsulta = tiposQuery.error ?? relacionesQuery.error;

  return (
    <div className="buscador-pagina">
      <header className="buscador-cabecera">
        <div>
          <h1>Registros con relaciones</h1>
          <p className="intro">
            Consulte los registros que participan en relaciones en cualquiera de los 21 tipos de
            Seguridad, revise sus vínculos y adjuntos en el panel derecho y exporte los listados a
            Excel.
          </p>
        </div>
      </header>

      <BarraFiltrosRelaciones
        borrador={borrador}
        tipos={tiposQuery.data?.tipos ?? []}
        puedeExportar={total > 0 && !relacionesQuery.isFetching}
        exportando={exportandoLista}
        onCambiarBorrador={(cambios) => setBorrador((prev) => ({ ...prev, ...cambios }))}
        onSeleccionarTipo={alSeleccionarTipo}
        onBuscar={alBuscar}
        onLimpiar={alLimpiar}
        onExportar={() => void alExportarLista()}
      />

      {aviso && (
        <div className="note grn aviso-estado" role="status">
          <span>{aviso}</span>
          <button
            type="button"
            className="btn-icono-sutil"
            onClick={() => setAviso(null)}
            aria-label="Cerrar aviso"
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>
      )}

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

      <div className="relaciones-split">
        <section className="panel-resultados" aria-label="Listado de registros con relaciones">
          <div className="toolbar-resultados">
            <div className="resumen-conteo" role="status" aria-live="polite">
              {relacionesQuery.isFetching ? (
                <span>Cargando registros con relaciones…</span>
              ) : total === 1 ? (
                <span>
                  <strong>1</strong> registro con relaciones
                </span>
              ) : (
                <span>
                  <strong>{total.toLocaleString("es-ES")}</strong> registros con relaciones
                </span>
              )}
            </div>

            <div className="controles-tabla">
              <label className="control-inline" htmlFor="relaciones-por-pagina">
                <span>Filas</span>
                <select
                  id="relaciones-por-pagina"
                  value={filtros.porPagina}
                  onChange={(e) =>
                    aplicarFiltros({ ...filtros, porPagina: Number(e.target.value), pagina: 1 })
                  }
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
            </div>
          </div>

          {!relacionesQuery.isFetching && total === 0 ? (
            <div className="estado-vacio">
              <h3>Sin registros con relaciones</h3>
              <p className="intro">
                No se ha encontrado ningún registro relacionado con los criterios seleccionados.
              </p>
              <div className="estado-vacio-acciones">
                <button type="button" className="btn btn-compacto" onClick={alLimpiar}>
                  Limpiar filtros
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="tabla-envoltura">
                <table className="tabla-registros">
                  <thead>
                    <tr>
                      <th scope="col" className="col-id">
                        N.º
                      </th>
                      <th scope="col" className="col-tipo">
                        Tipo
                      </th>
                      <th scope="col">Asunto</th>
                      <th scope="col" className="col-fecha">
                        Fecha
                      </th>
                      <th scope="col" className="col-juridicas">
                        Jurídicas
                      </th>
                      <th scope="col" className="col-contadores">
                        Rel. / Adj.
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((fila) => {
                      const estaSeleccionada =
                        seleccion?.idTipo === fila.idTipo && seleccion?.id === fila.id;
                      const jur = etiquetasJuridicas(fila.juridicas);

                      return (
                        <tr
                          key={`${fila.idTipo}-${fila.id}`}
                          className={estaSeleccionada ? "fila-seleccionada" : undefined}
                          aria-selected={estaSeleccionada}
                          onClick={() => setSeleccion({ idTipo: fila.idTipo, id: fila.id })}
                        >
                          <td className="col-id">
                            <button
                              type="button"
                              className="boton-fila"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSeleccion({ idTipo: fila.idTipo, id: fila.id });
                              }}
                              aria-label={`Ver relaciones del registro ${fila.id} de ${fila.tipo}`}
                            >
                              #{fila.id}
                            </button>
                          </td>
                          <td className="col-tipo">
                            <span className="insignia-tipo" title={`${fila.idTipo} · ${fila.tipo}`}>
                              {fila.tipoAlias}
                            </span>
                          </td>
                          <td className="col-asunto">
                            <span className="asunto-texto">{fila.asunto || "(Sin asunto)"}</span>
                          </td>
                          <td className="col-fecha">{formatearFecha(fila.fecha)}</td>
                          <td className="col-juridicas">
                            {jur.length > 0 ? (
                              <span className="lista-juridicas">
                                {jur.map((j) => (
                                  <span key={j} className="pill-juridica">
                                    {j}
                                  </span>
                                ))}
                              </span>
                            ) : (
                              <span className="texto-apagado">—</span>
                            )}
                          </td>
                          <td className="col-contadores">
                            <span
                              className={
                                fila.relacionesCount > 0
                                  ? "contador-item con-valor"
                                  : "contador-item"
                              }
                              title={`${fila.relacionesCount} relación(es)`}
                            >
                              <Icon nombre="link" tam="sm" />
                              {fila.relacionesCount}
                            </span>
                            <span
                              className={
                                fila.adjuntosCount > 0 ? "contador-item con-valor" : "contador-item"
                              }
                              title={`${fila.adjuntosCount} adjunto(s)`}
                            >
                              <Icon nombre="paperclip" tam="sm" />
                              {fila.adjuntosCount}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <nav className="paginacion" aria-label="Paginación de registros con relaciones">
                <button
                  type="button"
                  className="btn btn-compacto"
                  disabled={pagina <= 1 || relacionesQuery.isFetching}
                  onClick={() => aplicarFiltros({ ...filtros, pagina: pagina - 1 })}
                >
                  Anterior
                </button>
                <span className="paginacion-estado">
                  Página <strong>{pagina}</strong> de <strong>{totalPaginas}</strong>
                </span>
                <button
                  type="button"
                  className="btn btn-compacto"
                  disabled={pagina >= totalPaginas || relacionesQuery.isFetching}
                  onClick={() => aplicarFiltros({ ...filtros, pagina: pagina + 1 })}
                >
                  Siguiente
                </button>
              </nav>
            </>
          )}
        </section>

        <PanelDetalleRelaciones
          me={me}
          detalle={seleccion ? detalleQuery.data : undefined}
          cargando={seleccion !== null && detalleQuery.isFetching}
          error={seleccion && detalleQuery.error ? mensajeError(detalleQuery.error) : undefined}
          exportandoDetalle={exportandoDetalle}
          onExportarDetalle={() => void alExportarDetalle()}
          onAviso={setAviso}
          onCerrar={() => setSeleccion(null)}
        />
      </div>
    </div>
  );
}
