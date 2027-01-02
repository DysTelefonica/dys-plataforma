import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { Me } from "../../shared/me";
import type { DetalleRelaciones, RelacionDetalleItem } from "../../shared/relaciones";
import { urlDescargaAdjunto } from "../api";
import { etiquetasJuridicas, formatearFecha } from "../buscador/formato";
import { ModalAnadirRelacion } from "../ficha/ModalAnadirRelacion";
import { ModalEliminarRelacion } from "../ficha/ModalEliminarRelacion";
import { Icon } from "../Icon";
import { Pendientes } from "../pendientes/Pendientes";

type Props = {
  me: Me;
  detalle: DetalleRelaciones | undefined;
  cargando: boolean;
  error: string | undefined;
  exportandoDetalle: boolean;
  onExportarDetalle: () => void;
  onAviso: (mensaje: string) => void;
  onCerrar: () => void;
};

/** Right detail panel for Option A Split View: related records, attachments, and link to main record. */
export function PanelDetalleRelaciones({
  me,
  detalle,
  cargando,
  error,
  exportandoDetalle,
  onExportarDetalle,
  onAviso,
  onCerrar,
}: Props) {
  const soloLectura = me.suplantacion?.modo === "ver";
  const [anadirAbierto, setAnadirAbierto] = useState(false);
  const [relacionEliminar, setRelacionEliminar] = useState<RelacionDetalleItem | null>(null);

  const idTipoActual = detalle?.registro.idTipo;
  const idActual = detalle?.registro.id;

  // Reset open modals when selecting a different record in the master list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: idTipoActual and idActual intentionally reset modals on selection change.
  useEffect(() => {
    setAnadirAbierto(false);
    setRelacionEliminar(null);
  }, [idTipoActual, idActual]);

  if (cargando && !detalle) {
    return (
      <aside className="vista-rapida" aria-label="Detalle de relaciones">
        <p className="intro" role="status">
          Cargando relaciones y adjuntos del registro…
        </p>
      </aside>
    );
  }

  if (error) {
    return (
      <aside className="vista-rapida" aria-label="Detalle de relaciones">
        <div className="vista-rapida-cabecera">
          <h2>Detalle de relaciones</h2>
          <button
            type="button"
            className="btn-icono"
            aria-label="Cerrar panel de detalle"
            onClick={onCerrar}
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>
        <p className="note red" role="alert">
          {error}
        </p>
      </aside>
    );
  }

  if (!detalle) {
    return (
      <aside className="vista-rapida relaciones-detalle-vacio" aria-label="Detalle de relaciones">
        <div className="estado-vacio">
          <h3>Detalle del registro seleccionado</h3>
          <p className="intro">
            Seleccione una fila de la tabla para consultar sus registros relacionados, revisar sus
            documentos adjuntos y exportar los vínculos a Excel.
          </p>
        </div>
      </aside>
    );
  }

  const { registro, relacionados, adjuntos, almacenDisponible } = detalle;
  const jurPrincipal = etiquetasJuridicas(registro.juridicas);

  return (
    <aside className="vista-rapida" aria-label="Detalle de relaciones">
      <div className="vista-rapida-cabecera">
        <div className="vista-rapida-titulos">
          <span className="insignia-tipo">
            {registro.idTipo} · {registro.tipo}
          </span>
          <h2>
            #{registro.id} · {registro.asunto || "(Sin asunto)"}
          </h2>
        </div>
        <button
          type="button"
          className="btn-icono"
          aria-label="Cerrar panel de detalle"
          onClick={onCerrar}
        >
          <Icon nombre="x" tam="sm" />
        </button>
      </div>

      <div className="vista-rapida-cuerpo">
        <dl className="meta-rejilla">
          <div>
            <dt>Fecha</dt>
            <dd>{formatearFecha(registro.fecha)}</dd>
          </div>
          <div>
            <dt>Jurídicas</dt>
            <dd>
              {jurPrincipal.length > 0 ? (
                <span className="lista-juridicas">
                  {jurPrincipal.map((j) => (
                    <span key={j} className="pill-juridica">
                      {j}
                    </span>
                  ))}
                </span>
              ) : (
                "—"
              )}
            </dd>
          </div>
        </dl>

        <div className="barra-acciones">
          <Link
            to={`/registros/${registro.idTipo}/${registro.id}`}
            className="btn pri btn-compacto"
          >
            Abrir ficha principal
          </Link>
        </div>

        <section className="bloque-detalle">
          <div className="relaciones-subcabecera">
            <h3>Registros relacionados ({relacionados.length})</h3>
            <div className="relaciones-subacciones">
              {!soloLectura && (
                <button
                  type="button"
                  className="btn pri btn-compacto"
                  onClick={() => setAnadirAbierto(true)}
                >
                  <Icon nombre="plus" tam="sm" />
                  <span>Añadir relación</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-compacto"
                disabled={relacionados.length === 0 || exportandoDetalle}
                onClick={onExportarDetalle}
              >
                <Icon nombre="download" tam="sm" />
                <span>{exportandoDetalle ? "Exportando…" : "Exportar relacionados"}</span>
              </button>
            </div>
          </div>

          {relacionados.length === 0 ? (
            <p className="intro">No hay registros relacionados visibles para este registro.</p>
          ) : (
            <ul className="ficha-lista">
              {relacionados.map((rel) => {
                const jurRel = etiquetasJuridicas(rel.juridicas);
                return (
                  <li
                    key={`${rel.idRelacion}-${rel.idTipo}-${rel.idRegistro}`}
                    className="ficha-relacion-item"
                  >
                    <Link
                      to={`/registros/${rel.idTipo}/${rel.idRegistro}`}
                      className="ficha-relacion-card"
                    >
                      <div className="ficha-relacion-top">
                        <span className="insignia-tipo">{rel.tipoAlias}</span>
                        <span className="item-meta">{formatearFecha(rel.fecha)}</span>
                      </div>
                      <span className="ficha-relacion-asunto">
                        #{rel.idRegistro} · {rel.asunto ?? "Sin asunto"}
                      </span>
                      <div className="relaciones-card-pie">
                        <span className="ficha-relacion-direccion">
                          <Icon nombre="link" tam="sm" />
                          <span>
                            {rel.direccion === "origen"
                              ? "Vinculado desde este registro"
                              : "Vinculado hacia este registro"}
                          </span>
                        </span>
                        {jurRel.length > 0 && (
                          <span className="lista-juridicas">
                            {jurRel.map((j) => (
                              <span key={j} className="pill-juridica">
                                {j}
                              </span>
                            ))}
                          </span>
                        )}
                      </div>
                    </Link>
                    {!soloLectura && (
                      <div className="ficha-relacion-acciones">
                        <button
                          type="button"
                          className="btn btn-compacto btn-peligro-contorno"
                          aria-label={`Quitar relación con ${rel.tipoAlias} #${rel.idRegistro}`}
                          onClick={() => setRelacionEliminar(rel)}
                        >
                          <Icon nombre="trash" tam="sm" />
                          <span>Quitar</span>
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {relacionados.length > 0 && (
            <Pendientes
              lugar="relacionados"
              etiqueta="Lo que falta con los registros relacionados"
            />
          )}
        </section>

        <section className="bloque-detalle">
          <h3>Documentos adjuntos ({adjuntos.length})</h3>
          {!almacenDisponible && adjuntos.length > 0 && (
            <p className="note amb" role="status">
              El almacén de documentos no está disponible temporalmente. No es posible descargar los
              archivos en este momento.
            </p>
          )}
          {adjuntos.length === 0 ? (
            <p className="intro">Este registro no tiene documentos adjuntos.</p>
          ) : (
            <ul className="lista-simple">
              {adjuntos.map((adj) => {
                const nombreVisible = adj.nombreLocal ?? adj.nombreAlmacen ?? `Adjunto #${adj.id}`;
                return (
                  <li key={adj.id}>
                    <span className="item-titulo">
                      <Icon nombre="paperclip" tam="sm" />
                      <span>{nombreVisible}</span>
                      {adj.encriptado && <span className="pill-aviso">Cifrado</span>}
                    </span>
                    <span className="item-meta">
                      {formatearFecha(adj.fecha)}
                      {almacenDisponible ? (
                        <a
                          href={urlDescargaAdjunto(registro.idTipo, registro.id, adj.id)}
                          download
                          className="enlace-descarga-inline"
                        >
                          <Icon nombre="download" tam="sm" />
                          <span>Descargar</span>
                        </a>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {!soloLectura && (
        <>
          <ModalAnadirRelacion
            abierto={anadirAbierto}
            idTipoOrigen={registro.idTipo}
            idRegistroOrigen={registro.id}
            asuntoOrigen={registro.asunto}
            relacionesExistentes={relacionados}
            me={me}
            onCerrar={() => setAnadirAbierto(false)}
            onExito={onAviso}
          />
          <ModalEliminarRelacion
            abierto={relacionEliminar !== null}
            idTipoOrigen={registro.idTipo}
            idRegistroOrigen={registro.id}
            relacion={relacionEliminar}
            me={me}
            onCerrar={() => setRelacionEliminar(null)}
            onExito={onAviso}
          />
        </>
      )}
    </aside>
  );
}
