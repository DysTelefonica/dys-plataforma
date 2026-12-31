import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  CLAVE_RECUENTO_INALCANZABLES,
  comprobarAnexosInalcanzables,
  descargarExcel,
  ErrorApi,
  RUTA_EXPORTAR_INALCANZABLES,
} from "./api";
import { Icon } from "./Icon";
import { TablaInalcanzables } from "./inalcanzables/TablaInalcanzables";

function mensajeError(error: unknown): string {
  if (error instanceof ErrorApi && error.texto) return error.texto;
  return "No se ha podido completar la comprobación de anexos. Inténtelo de nuevo.";
}

function formatearFechaHora(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  return new Intl.DateTimeFormat("es-ES", {
    dateStyle: "short",
    timeStyle: "medium",
    timeZone: "Europe/Madrid",
  }).format(fecha);
}

/**
 * On-demand Unreachable Attachments Check (`SEG-003`), Option A KPI Cards + table.
 * User-triggered: this page asks for nothing on mount. Only the count of the home page is asked on opening it.
 */
export function PaginaInalcanzables() {
  const queryClient = useQueryClient();
  const [exportando, setExportando] = useState(false);
  const [errorExportacion, setErrorExportacion] = useState<string | null>(null);

  const comprobacion = useMutation({
    mutationFn: comprobarAnexosInalcanzables,
    onMutate: () => {
      setErrorExportacion(null);
    },
    onSuccess: async ({ totalInalcanzables }) => {
      // The home page tells this one, not an earlier count still on its way.
      await queryClient.cancelQueries({ queryKey: CLAVE_RECUENTO_INALCANZABLES });
      queryClient.setQueryData(CLAVE_RECUENTO_INALCANZABLES, totalInalcanzables);
    },
  });

  const alComprobar = () => {
    comprobacion.mutate();
  };

  const alExportar = async () => {
    setErrorExportacion(null);
    setExportando(true);
    try {
      await descargarExcel(RUTA_EXPORTAR_INALCANZABLES, "anexos-inalcanzables.xlsx");
    } catch (error) {
      setErrorExportacion(mensajeError(error));
    } finally {
      setExportando(false);
    }
  };

  const resultado = comprobacion.data;

  return (
    <div className="buscador-pagina">
      <header className="buscador-cabecera">
        <div>
          <h1>Anexos inalcanzables</h1>
          <p className="intro">
            Compruebe bajo demanda si todos los documentos adjuntos registrados existen en el
            almacén de archivos. Esta comprobación solo se ejecuta cuando usted la inicia.
          </p>
        </div>
      </header>

      {!resultado && !comprobacion.error && (
        <section className="panel-resultados inalcanzables-cta" aria-label="Iniciar comprobación">
          <div className="estado-vacio">
            <h3>Comprobación bajo demanda del almacén</h3>
            <p className="intro">
              Al pulsar el botón, el servidor revisará todos los adjuntos registrados y verificará
              su disponibilidad en el almacén sin modificar ningún dato ni archivo.
            </p>
            <div className="estado-vacio-acciones">
              <button
                type="button"
                className="btn pri"
                disabled={comprobacion.isPending}
                onClick={alComprobar}
              >
                <Icon nombre="alert" tam="sm" />
                <span>
                  {comprobacion.isPending ? "Comprobando anexos…" : "Comprobar anexos ahora"}
                </span>
              </button>
            </div>
            {comprobacion.isPending && (
              <p className="intro" role="status">
                Revisando los archivos en el almacén de documentos…
              </p>
            )}
          </div>
        </section>
      )}

      {comprobacion.error && (
        <section className="panel-resultados" aria-label="Error en la comprobación">
          <p className="note red" role="alert">
            {mensajeError(comprobacion.error)}
          </p>
          <div className="barra-acciones">
            <button
              type="button"
              className="btn pri btn-compacto"
              disabled={comprobacion.isPending}
              onClick={alComprobar}
            >
              {comprobacion.isPending ? "Comprobando anexos…" : "Volver a comprobar ahora"}
            </button>
          </div>
        </section>
      )}

      {resultado && (
        <>
          <section className="kpi-rejilla" aria-label="Resumen de la comprobación">
            <article className="kpi-tarjeta kpi-blu">
              <span className="kpi-etiqueta">Adjuntos revisados</span>
              <strong className="kpi-valor">
                {resultado.totalRevisados.toLocaleString("es-ES")}
              </strong>
            </article>
            <article className="kpi-tarjeta kpi-grn">
              <span className="kpi-etiqueta">Accesibles en almacén</span>
              <strong className="kpi-valor">
                {resultado.totalAccesibles.toLocaleString("es-ES")}
              </strong>
            </article>
            <article
              className={
                resultado.totalInalcanzables > 0 ? "kpi-tarjeta kpi-red" : "kpi-tarjeta kpi-grn"
              }
            >
              <span className="kpi-etiqueta">Inalcanzables</span>
              <strong className="kpi-valor">
                {resultado.totalInalcanzables.toLocaleString("es-ES")}
              </strong>
            </article>
          </section>

          {errorExportacion && (
            <p className="note amb" role="alert">
              {errorExportacion}
            </p>
          )}

          <section className="panel-resultados" aria-label="Resultado de anexos inalcanzables">
            <div className="toolbar-resultados">
              <div className="resumen-conteo" role="status" aria-live="polite">
                <span>
                  Última comprobación: <strong>{formatearFechaHora(resultado.comprobadoEn)}</strong>
                </span>
              </div>

              <div className="barra-acciones">
                <button
                  type="button"
                  className="btn pri btn-compacto"
                  disabled={comprobacion.isPending}
                  onClick={alComprobar}
                >
                  {comprobacion.isPending ? "Comprobando…" : "Volver a comprobar ahora"}
                </button>
                <button
                  type="button"
                  className="btn btn-compacto"
                  disabled={
                    resultado.totalInalcanzables === 0 || exportando || comprobacion.isPending
                  }
                  onClick={() => void alExportar()}
                >
                  <Icon nombre="download" tam="sm" />
                  <span>{exportando ? "Exportando…" : "Exportar Excel"}</span>
                </button>
              </div>
            </div>

            {resultado.totalInalcanzables === 0 ? (
              <p className="note grn" role="status">
                Todos los documentos adjuntos revisados están accesibles en el almacén.
              </p>
            ) : (
              <TablaInalcanzables elementos={resultado.elementos} />
            )}
          </section>
        </>
      )}
    </div>
  );
}
