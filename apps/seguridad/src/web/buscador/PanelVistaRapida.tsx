import type { ResumenRegistro } from "../../shared/buscador";
import { Icon } from "../Icon";
import { etiquetasJuridicas, formatearFecha } from "./formato";

type Props = {
  resumen: ResumenRegistro | undefined;
  cargando: boolean;
  error: string | undefined;
  onCerrar: () => void;
  onAbrirRelacionado: (idTipo: number, idRegistro: number) => void;
};

export function PanelVistaRapida({
  resumen,
  cargando,
  error,
  onCerrar,
  onAbrirRelacionado,
}: Props) {
  return (
    <aside className="vista-rapida" aria-label="Vista rápida del registro">
      <div className="vista-rapida-cabecera">
        <div className="vista-rapida-titulos">
          {resumen ? (
            <>
              <span className="insignia-tipo">
                {resumen.idTipo} · {resumen.tipo}
              </span>
              <h2>
                #{resumen.id} · {resumen.asunto || "(Sin asunto)"}
              </h2>
            </>
          ) : (
            <h2>Vista rápida</h2>
          )}
        </div>
        <button
          type="button"
          className="btn-icono"
          onClick={onCerrar}
          aria-label="Cerrar vista rápida"
          title="Cerrar vista rápida"
        >
          <Icon nombre="x" tam="sm" />
        </button>
      </div>

      {cargando ? (
        <p className="intro" role="status">
          Cargando detalle del registro…
        </p>
      ) : error ? (
        <p className="note red" role="alert">
          {error}
        </p>
      ) : resumen ? (
        <div className="vista-rapida-cuerpo">
          <dl className="meta-rejilla">
            <div>
              <dt>Fecha</dt>
              <dd>{formatearFecha(resumen.fecha)}</dd>
            </div>
            <div>
              <dt>Fecha de registro</dt>
              <dd>{formatearFecha(resumen.fechaRegistro)}</dd>
            </div>
            <div>
              <dt>Registrado por</dt>
              <dd>{resumen.usuarioRegistra ?? "—"}</dd>
            </div>
            {resumen.subtipo && (
              <div>
                <dt>Subtipo</dt>
                <dd>{resumen.subtipo}</dd>
              </div>
            )}
            <div className="meta-completo">
              <dt>Entidades jurídicas</dt>
              <dd>
                {etiquetasJuridicas(resumen.juridicas).length > 0 ? (
                  <span className="lista-juridicas">
                    {etiquetasJuridicas(resumen.juridicas).map((j) => (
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

          <section className="bloque-detalle">
            <h3>Notas</h3>
            {resumen.notas ? (
              <p className="notas-texto">{resumen.notas}</p>
            ) : (
              <p className="intro">Sin notas registradas.</p>
            )}
          </section>

          {resumen.campos.length > 0 && (
            <section className="bloque-detalle">
              <h3>Campos específicos</h3>
              <dl className="meta-rejilla">
                {resumen.campos.map((campo) => (
                  <div key={campo.columna}>
                    <dt>{campo.etiqueta}</dt>
                    <dd>
                      {campo.tipo === "fecha" ? formatearFecha(campo.valor) : (campo.valor ?? "—")}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <section className="bloque-detalle">
            <h3>Adjuntos ({resumen.adjuntos.length})</h3>
            {resumen.adjuntos.length === 0 ? (
              <p className="intro">Este registro no tiene adjuntos.</p>
            ) : (
              <>
                <ul className="lista-simple">
                  {resumen.adjuntos.map((adj) => (
                    <li key={adj.id}>
                      <span className="item-titulo">
                        <Icon nombre="paperclip" tam="sm" />
                        <span>{adj.nombre}</span>
                      </span>
                      <span className="item-meta">
                        {formatearFecha(adj.fecha)}
                        {adj.encriptado && <span className="pill-aviso">Cifrado</span>}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="nota-proxima">Descarga en T5.4.</p>
              </>
            )}
          </section>

          <section className="bloque-detalle">
            <h3>Registros relacionados ({resumen.relaciones.length})</h3>
            {resumen.relaciones.length === 0 ? (
              <p className="intro">Sin registros relacionados.</p>
            ) : (
              <ul className="lista-simple">
                {resumen.relaciones.map((rel) => (
                  <li key={rel.idRelacion}>
                    <button
                      type="button"
                      className="item-relacion-btn"
                      onClick={() => onAbrirRelacionado(rel.idTipo, rel.idRegistro)}
                    >
                      <span className="insignia-tipo">{rel.tipoAlias}</span>
                      <span className="rel-asunto">
                        #{rel.idRegistro} · {rel.asunto ?? "Sin asunto"}
                      </span>
                      <span className="item-meta">{formatearFecha(rel.fecha)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="vista-rapida-pie">
            <button type="button" className="btn btn-compacto" disabled aria-disabled="true">
              Ver ficha completa (próximamente en T5.4)
            </button>
          </div>
        </div>
      ) : null}
    </aside>
  );
}
