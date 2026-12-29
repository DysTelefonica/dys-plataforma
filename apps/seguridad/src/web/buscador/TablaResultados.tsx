import type { FilaRegistro, OrdenRegistros, RespuestaRegistros } from "../../shared/buscador";
import { Icon } from "../Icon";
import { type ChipFiltro, etiquetasJuridicas, formatearFecha } from "./formato";

const OPCIONES_ORDEN: readonly { valor: OrdenRegistros; etiqueta: string }[] = [
  { valor: "tipo_asc", etiqueta: "Tipo y n.º (predeterminado)" },
  { valor: "fecha_desc", etiqueta: "Fecha (más recientes)" },
  { valor: "fecha_asc", etiqueta: "Fecha (más antiguas)" },
  { valor: "asunto_asc", etiqueta: "Asunto (A–Z)" },
];

type Seleccion = { idTipo: number; id: number } | null;

type Props = {
  respuesta: RespuestaRegistros | undefined;
  cargando: boolean;
  orden: OrdenRegistros;
  porPagina: number;
  chips: readonly ChipFiltro[];
  seleccion: Seleccion;
  exportando: boolean;
  onCambiarOrden: (orden: OrdenRegistros) => void;
  onCambiarPorPagina: (porPagina: number) => void;
  onCambiarPagina: (pagina: number) => void;
  onSeleccionarFila: (fila: FilaRegistro) => void;
  onExportar: () => void;
  onLimpiar: () => void;
  onAbrirCatalogo: () => void;
};

export function TablaResultados({
  respuesta,
  cargando,
  orden,
  porPagina,
  chips,
  seleccion,
  exportando,
  onCambiarOrden,
  onCambiarPorPagina,
  onCambiarPagina,
  onSeleccionarFila,
  onExportar,
  onLimpiar,
  onAbrirCatalogo,
}: Props) {
  const total = respuesta?.total ?? 0;
  const pagina = respuesta?.pagina ?? 1;
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const requiereFiltro = respuesta?.requiereFiltro ?? false;
  const puedeExportar = !requiereFiltro && total > 0 && !exportando && !cargando;

  return (
    <section className="panel-resultados" aria-label="Resultados de búsqueda">
      <div className="toolbar-resultados">
        <div className="resumen-conteo" role="status" aria-live="polite">
          {cargando ? (
            <span>Buscando registros…</span>
          ) : requiereFiltro ? (
            <span>Indique algún criterio o seleccione un tipo para buscar</span>
          ) : total === 1 ? (
            <span>
              <strong>1</strong> registro encontrado
            </span>
          ) : (
            <span>
              <strong>{total.toLocaleString("es-ES")}</strong> registros encontrados
            </span>
          )}
        </div>

        <div className="controles-tabla">
          <label className="control-inline" htmlFor="buscador-orden">
            <span>Orden</span>
            <select
              id="buscador-orden"
              value={orden}
              onChange={(e) => onCambiarOrden(e.target.value as OrdenRegistros)}
            >
              {OPCIONES_ORDEN.map((op) => (
                <option key={op.valor} value={op.valor}>
                  {op.etiqueta}
                </option>
              ))}
            </select>
          </label>

          <label className="control-inline" htmlFor="buscador-por-pagina">
            <span>Filas</span>
            <select
              id="buscador-por-pagina"
              value={porPagina}
              onChange={(e) => onCambiarPorPagina(Number(e.target.value))}
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>

          <button
            type="button"
            className="btn btn-compacto"
            disabled={!puedeExportar}
            onClick={onExportar}
          >
            <Icon nombre="download" tam="sm" />
            <span>{exportando ? "Exportando…" : "Exportar Excel"}</span>
          </button>
        </div>
      </div>

      {chips.length > 0 && (
        <section className="chips-activos" aria-label="Filtros aplicados">
          {chips.map((chip) => (
            <span className="chip-activo" key={chip.id}>
              <span className="chip-etiqueta">{chip.etiqueta}:</span> <strong>{chip.valor}</strong>
              <button
                type="button"
                className="chip-quitar"
                aria-label={`Quitar filtro ${chip.etiqueta}`}
                onClick={chip.alQuitar}
              >
                ×
              </button>
            </span>
          ))}
          <button type="button" className="enlace-limpiar" onClick={onLimpiar}>
            Quitar todos
          </button>
        </section>
      )}

      {requiereFiltro ? (
        <div className="estado-vacio">
          <h3>Busque en los 21 tipos de Seguridad</h3>
          <p className="intro">
            Escriba palabras clave de asunto o notas, un n.º de registro, marque una entidad
            jurídica o seleccione uno de los 21 tipos para listar todos sus registros y desplegar
            sus filtros específicos.
          </p>
          <div className="estado-vacio-acciones">
            <button type="button" className="btn btn-compacto" onClick={onAbrirCatalogo}>
              <Icon nombre="catalog" tam="sm" />
              <span>Ver catálogo de los 21 tipos</span>
            </button>
          </div>
        </div>
      ) : !cargando && total === 0 ? (
        <div className="estado-vacio">
          <h3>Sin resultados</h3>
          <p className="intro">
            No se ha encontrado ningún registro con los criterios indicados. Pruebe a ampliar las
            fechas o a retirar algún filtro.
          </p>
          <div className="estado-vacio-acciones">
            <button type="button" className="btn btn-compacto" onClick={onLimpiar}>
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
                    Adj. / Rel.
                  </th>
                </tr>
              </thead>
              <tbody>
                {(respuesta?.filas ?? []).map((fila) => {
                  const estaSeleccionada =
                    seleccion?.idTipo === fila.idTipo && seleccion?.id === fila.id;
                  const jur = etiquetasJuridicas(fila.juridicas);

                  return (
                    <tr
                      key={`${fila.idTipo}-${fila.id}`}
                      className={estaSeleccionada ? "fila-seleccionada" : undefined}
                      aria-selected={estaSeleccionada}
                      onClick={() => onSeleccionarFila(fila)}
                    >
                      <td className="col-id">
                        <button
                          type="button"
                          className="boton-fila"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSeleccionarFila(fila);
                          }}
                          aria-label={`Abrir vista rápida del registro ${fila.id} de ${fila.tipo}`}
                        >
                          #{fila.id}
                        </button>
                      </td>
                      <td className="col-tipo">
                        <span className="insignia-tipo" title={`${fila.idTipo} · ${fila.tipo}`}>
                          {fila.tipoAlias}
                        </span>
                        {fila.subtipo && <small className="subtipo-fila">{fila.subtipo}</small>}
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
                            fila.adjuntos > 0 ? "contador-item con-valor" : "contador-item"
                          }
                          title={`${fila.adjuntos} adjunto(s)`}
                        >
                          <Icon nombre="paperclip" tam="sm" />
                          {fila.adjuntos}
                        </span>
                        <span
                          className={
                            fila.relaciones > 0 ? "contador-item con-valor" : "contador-item"
                          }
                          title={`${fila.relaciones} relación(es)`}
                        >
                          <Icon nombre="link" tam="sm" />
                          {fila.relaciones}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <nav className="paginacion" aria-label="Paginación de resultados">
            <button
              type="button"
              className="btn btn-compacto"
              disabled={pagina <= 1 || cargando}
              onClick={() => onCambiarPagina(pagina - 1)}
            >
              Anterior
            </button>
            <span className="paginacion-estado">
              Página <strong>{pagina}</strong> de <strong>{totalPaginas}</strong>
            </span>
            <button
              type="button"
              className="btn btn-compacto"
              disabled={pagina >= totalPaginas || cargando}
              onClick={() => onCambiarPagina(pagina + 1)}
            >
              Siguiente
            </button>
          </nav>
        </>
      )}
    </section>
  );
}
