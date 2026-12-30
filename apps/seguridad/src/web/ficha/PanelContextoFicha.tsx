import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { AdjuntoFicha, FichaRegistro, RelacionFicha } from "../../shared/ficha";
import type { Me } from "../../shared/me";
import { urlDescargaAdjunto, urlDescargaAyuda } from "../api";
import { formatearFecha } from "../buscador/formato";
import { Icon } from "../Icon";
import { ModalAnadirRelacion } from "./ModalAnadirRelacion";
import { ModalEliminarAdjunto } from "./ModalEliminarAdjunto";
import { ModalEliminarRelacion } from "./ModalEliminarRelacion";
import { ModalSubirAdjunto } from "./ModalSubirAdjunto";

type Props = {
  ficha: FichaRegistro;
  me: Me;
  onAviso: (mensaje: string) => void;
};

/** Left sticky context column: attachments, bidirectional relations, and contextual help documents. */
export function PanelContextoFicha({ ficha, me, onAviso }: Props) {
  const soloLectura = me.suplantacion?.modo === "ver";

  const [subirAbierto, setSubirAbierto] = useState(false);
  const [adjuntoEliminar, setAdjuntoEliminar] = useState<AdjuntoFicha | null>(null);
  const [anadirRelacionAbierto, setAnadirRelacionAbierto] = useState(false);
  const [relacionEliminar, setRelacionEliminar] = useState<RelacionFicha | null>(null);

  // Reset open modals when navigating to a different record.
  // biome-ignore lint/correctness/useExhaustiveDependencies: idTipo and id intentionally reset modals on record change.
  useEffect(() => {
    setSubirAbierto(false);
    setAdjuntoEliminar(null);
    setAnadirRelacionAbierto(false);
    setRelacionEliminar(null);
  }, [ficha.idTipo, ficha.id]);

  return (
    <aside className="ficha-lateral" aria-label="Documentos adjuntos, relaciones y ayuda">
      <section className="ficha-bloque">
        <div className="ficha-bloque-cabecera">
          <h2>Documentos adjuntos ({ficha.adjuntos.length})</h2>
          {!soloLectura && (
            <button
              type="button"
              className="btn btn-compacto"
              disabled={!ficha.almacenDisponible}
              title={
                ficha.almacenDisponible
                  ? "Subir un nuevo documento adjunto"
                  : "El almacén de documentos no está disponible temporalmente."
              }
              onClick={() => setSubirAbierto(true)}
            >
              <Icon nombre="upload" tam="sm" />
              <span>Subir adjunto</span>
            </button>
          )}
        </div>
        {!ficha.almacenDisponible && (!soloLectura || ficha.adjuntos.length > 0) && (
          <p className="note amb" role="status">
            El almacén de documentos no está disponible temporalmente. No es posible subir,
            descargar ni eliminar archivos en este momento.
          </p>
        )}
        {ficha.adjuntos.length === 0 ? (
          <p className="intro">Este registro no tiene documentos adjuntos.</p>
        ) : (
          <ul className="ficha-lista">
            {ficha.adjuntos.map((adj) => {
              const nombreVisible = adj.nombreLocal ?? adj.nombreAlmacen ?? `Adjunto #${adj.id}`;
              return (
                <li key={adj.id} className="ficha-adjunto-item">
                  <div className="ficha-adjunto-cabecera">
                    <span className="ficha-adjunto-nombre">
                      <Icon nombre="paperclip" tam="sm" />
                      <span>{nombreVisible}</span>
                    </span>
                    {adj.encriptado && <span className="pill-aviso">Cifrado</span>}
                  </div>
                  <div className="ficha-adjunto-meta">
                    {adj.nombreAlmacen && (
                      <code className="ficha-codigo-archivo" title="Código en almacén">
                        {adj.nombreAlmacen}
                      </code>
                    )}
                    <span className="item-meta">{formatearFecha(adj.fecha)}</span>
                  </div>
                  <div className="ficha-adjunto-acciones">
                    {ficha.almacenDisponible ? (
                      <a
                        href={urlDescargaAdjunto(ficha.idTipo, ficha.id, adj.id)}
                        download
                        className="btn btn-compacto"
                      >
                        <Icon nombre="download" tam="sm" />
                        <span>Descargar</span>
                      </a>
                    ) : (
                      <span className="nota-proxima">Descarga no disponible</span>
                    )}
                    {!soloLectura && (
                      <button
                        type="button"
                        className="btn btn-compacto btn-peligro-contorno"
                        disabled={!ficha.almacenDisponible}
                        aria-label={`Quitar adjunto ${nombreVisible}`}
                        title={
                          ficha.almacenDisponible
                            ? `Quitar adjunto ${nombreVisible}`
                            : "El almacén de documentos no está disponible temporalmente."
                        }
                        onClick={() => setAdjuntoEliminar(adj)}
                      >
                        <Icon nombre="trash" tam="sm" />
                        <span>Quitar</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="ficha-bloque">
        <div className="ficha-bloque-cabecera">
          <h2>Registros relacionados ({ficha.relaciones.length})</h2>
          {!soloLectura && (
            <button
              type="button"
              className="btn btn-compacto"
              onClick={() => setAnadirRelacionAbierto(true)}
            >
              <Icon nombre="plus" tam="sm" />
              <span>Añadir relación</span>
            </button>
          )}
        </div>
        {ficha.relaciones.length === 0 ? (
          <p className="intro">Este registro no tiene registros relacionados.</p>
        ) : (
          <ul className="ficha-lista">
            {ficha.relaciones.map((rel) => (
              <li
                key={`${rel.idRelacion}-${rel.idTipo}-${rel.idRegistro}-${rel.direccion}`}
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
                  <span className="ficha-relacion-direccion">
                    <Icon nombre="link" tam="sm" />
                    <span>
                      {rel.direccion === "origen"
                        ? "Vinculado desde este registro"
                        : "Vinculado hacia este registro"}
                    </span>
                  </span>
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
            ))}
          </ul>
        )}
      </section>

      <section className="ficha-bloque">
        <h2>Documentación de ayuda ({ficha.documentosAyuda.length})</h2>
        {!ficha.almacenDisponible && ficha.documentosAyuda.length > 0 && (
          <p className="note amb" role="status">
            El almacén de documentos no está disponible temporalmente.
          </p>
        )}
        {ficha.documentosAyuda.length === 0 ? (
          <p className="intro">No hay documentación de ayuda asociada a este tipo de registro.</p>
        ) : (
          <ul className="ficha-lista">
            {ficha.documentosAyuda.map((doc) => (
              <li key={`${doc.formulario}:${doc.archivo}`} className="ficha-ayuda-item">
                <span className="ficha-adjunto-nombre">
                  <Icon nombre="book" tam="sm" />
                  <span>{doc.archivo}</span>
                </span>
                {ficha.almacenDisponible ? (
                  <a
                    href={urlDescargaAyuda(doc.formulario, doc.archivo)}
                    download
                    className="btn btn-compacto"
                  >
                    <Icon nombre="download" tam="sm" />
                    <span>Descargar</span>
                  </a>
                ) : (
                  <span className="nota-proxima">No disponible</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {!soloLectura && (
        <>
          <ModalSubirAdjunto
            abierto={subirAbierto}
            idTipo={ficha.idTipo}
            idRegistro={ficha.id}
            adjuntosExistentes={ficha.adjuntos}
            me={me}
            onCerrar={() => setSubirAbierto(false)}
            onExito={onAviso}
          />
          <ModalEliminarAdjunto
            abierto={adjuntoEliminar !== null}
            idTipo={ficha.idTipo}
            idRegistro={ficha.id}
            adjunto={adjuntoEliminar}
            me={me}
            onCerrar={() => setAdjuntoEliminar(null)}
            onExito={onAviso}
          />
          <ModalAnadirRelacion
            abierto={anadirRelacionAbierto}
            idTipoOrigen={ficha.idTipo}
            idRegistroOrigen={ficha.id}
            asuntoOrigen={ficha.asunto}
            relacionesExistentes={ficha.relaciones}
            me={me}
            onCerrar={() => setAnadirRelacionAbierto(false)}
            onExito={onAviso}
          />
          <ModalEliminarRelacion
            abierto={relacionEliminar !== null}
            idTipoOrigen={ficha.idTipo}
            idRegistroOrigen={ficha.id}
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
