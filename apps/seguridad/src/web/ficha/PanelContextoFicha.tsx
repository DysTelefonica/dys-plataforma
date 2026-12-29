import { Link } from "react-router";
import type { FichaRegistro } from "../../shared/ficha";
import { urlDescargaAdjunto, urlDescargaAyuda } from "../api";
import { formatearFecha } from "../buscador/formato";
import { Icon } from "../Icon";

type Props = {
  ficha: FichaRegistro;
};

/** Left sticky context column: attachments, bidirectional relations, and contextual help documents. */
export function PanelContextoFicha({ ficha }: Props) {
  return (
    <aside className="ficha-lateral" aria-label="Documentos adjuntos, relaciones y ayuda">
      <section className="ficha-bloque">
        <h2>Documentos adjuntos ({ficha.adjuntos.length})</h2>
        {!ficha.almacenDisponible && ficha.adjuntos.length > 0 && (
          <p className="note amb" role="status">
            El almacén de documentos no está disponible temporalmente. No es posible descargar los
            archivos en este momento.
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
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="ficha-bloque">
        <h2>Registros relacionados ({ficha.relaciones.length})</h2>
        {ficha.relaciones.length === 0 ? (
          <p className="intro">Este registro no tiene registros relacionados.</p>
        ) : (
          <ul className="ficha-lista">
            {ficha.relaciones.map((rel) => (
              <li key={`${rel.idTipo}-${rel.idRegistro}-${rel.direccion}`}>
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
    </aside>
  );
}
