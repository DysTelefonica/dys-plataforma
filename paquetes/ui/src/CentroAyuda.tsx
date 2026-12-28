import { useEffect, useMemo, useRef, useState } from "react";
import {
  type ArticuloAyuda,
  buscarArticulosAyuda,
  type CapturaAyuda,
  type CategoriaAyuda,
  ETIQUETAS_CATEGORIA,
  formatearFechaNovedad,
  type NovedadAyuda,
  type SoporteAyuda,
} from "./ayuda";
import { TRAZOS_COMUNES, Trazo } from "./Icon";

const CATEGORIAS: readonly CategoriaAyuda[] = [
  "primeros-pasos",
  "como-hacer",
  "referencia",
  "explicacion",
];

export type PropsCentroAyuda<Rol extends string = string> = {
  /** Nombre visible de la aplicación. */
  aplicacion: string;
  /** Subtítulo opcional bajo el encabezado principal. */
  subtitulo?: string;
  /** Catálogo de artículos de ayuda. */
  articulos: readonly ArticuloAyuda<Rol>[];
  /** Lista opcional de novedades recientes. */
  novedades?: readonly NovedadAyuda[];
  /** Bloque de soporte e incidencias. */
  soporte?: SoporteAyuda;
  /** Rol activo para filtrar artículos. */
  rol?: Rol;
  /** Nombre legible del perfil actual. */
  etiquetaRol?: string;
  /** Pantalla desde la que la persona llegó al Centro de Ayuda. */
  rutaOrigen?: string;
};

/** Página completa de Centro de Ayuda con buscador, categorías, capturas y soporte. */
export function CentroAyuda<Rol extends string = string>({
  aplicacion,
  subtitulo = "Guías prácticas, referencia rápida y explicaciones de la aplicación.",
  articulos,
  novedades = [],
  soporte,
  rol,
  etiquetaRol,
  rutaOrigen,
}: PropsCentroAyuda<Rol>) {
  const [consulta, setConsulta] = useState("");
  const [categoria, setCategoria] = useState<CategoriaAyuda | "todas">("todas");
  const [fallidas, setFallidas] = useState<ReadonlySet<string>>(() => new Set());
  const [capturaActiva, setCapturaActiva] = useState<CapturaAyuda | null>(null);
  const visorRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialogo = visorRef.current;
    if (!dialogo) return;
    if (capturaActiva) {
      if (!dialogo.open) dialogo.showModal();
    } else if (dialogo.open) {
      dialogo.close();
    }
  }, [capturaActiva]);

  const marcarFallida = (src: string) => {
    setFallidas((actual) => {
      if (actual.has(src)) return actual;
      const siguiente = new Set(actual);
      siguiente.add(src);
      return siguiente;
    });
  };

  const porConsulta = useMemo(
    () => buscarArticulosAyuda(articulos, consulta, { rol }),
    [articulos, consulta, rol],
  );

  const conteoPorCategoria = useMemo(() => {
    const cuentas: Record<CategoriaAyuda, number> = {
      "primeros-pasos": 0,
      "como-hacer": 0,
      referencia: 0,
      explicacion: 0,
    };
    for (const a of porConsulta) {
      cuentas[a.categoria] += 1;
    }
    return cuentas;
  }, [porConsulta]);

  const filtrados = useMemo(
    () =>
      categoria === "todas" ? porConsulta : porConsulta.filter((a) => a.categoria === categoria),
    [porConsulta, categoria],
  );

  return (
    <div className="ayuda-centro">
      <header className="ayuda-cab">
        <div>
          <h1>{`Ayuda de ${aplicacion}`}</h1>
          <p className="sub">{subtitulo}</p>
        </div>
        <search className="ayuda-buscador">
          <label className="sr" htmlFor="ayuda-consulta">
            Buscar en la ayuda
          </label>
          <Trazo d={TRAZOS_COMUNES.search} tam="sm" />
          <input
            id="ayuda-consulta"
            type="search"
            value={consulta}
            onChange={(e) => setConsulta(e.target.value)}
            placeholder="Buscar guías, pantallas, campos o acciones…"
            autoComplete="off"
          />
        </search>
      </header>

      <fieldset className="ayuda-filtros">
        <legend className="sr">Filtrar guías por categoría</legend>
        <button
          type="button"
          className="ayuda-filtro"
          aria-pressed={categoria === "todas"}
          onClick={() => setCategoria("todas")}
        >
          <span>Todas</span>
          <span className="ayuda-cuenta num">{porConsulta.length}</span>
        </button>
        {CATEGORIAS.map((clave) => (
          <button
            key={clave}
            type="button"
            className="ayuda-filtro"
            aria-pressed={categoria === clave}
            onClick={() => setCategoria(clave)}
          >
            <span>{ETIQUETAS_CATEGORIA[clave]}</span>
            <span className="ayuda-cuenta num">{conteoPorCategoria[clave]}</span>
          </button>
        ))}
      </fieldset>

      <section aria-label="Guías disponibles">
        {filtrados.length === 0 ? (
          <div className="card ayuda-vacio">
            <p>
              <strong>No hay guías que coincidan con esa búsqueda.</strong>
            </p>
            <p className="sub">
              Pruebe con otro término o limpie los filtros para ver todo el catálogo disponible.
            </p>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setConsulta("");
                setCategoria("todas");
              }}
            >
              Limpiar búsqueda y filtros
            </button>
          </div>
        ) : (
          <ul className="ayuda-lista">
            {filtrados.map((articulo, indice) => {
              const capturasVisibles = (articulo.capturas ?? []).filter(
                (c) => !fallidas.has(c.src),
              );
              return (
                <li key={articulo.id} className="card ayuda-articulo">
                  <details className="ayuda-detalle" open={filtrados.length <= 3 || indice === 0}>
                    <summary className="ayuda-articulo-cab">
                      <div className="ayuda-articulo-titular">
                        <span className="badge b-gry">
                          {ETIQUETAS_CATEGORIA[articulo.categoria]}
                        </span>
                        <h2>{articulo.titulo}</h2>
                        <p className="sub">{articulo.resumen}</p>
                      </div>
                      <Trazo d={TRAZOS_COMUNES.down} tam="sm" />
                    </summary>
                    <div className="ayuda-articulo-cuerpo">
                      {articulo.pasos && articulo.pasos.length > 0 && (
                        <ol className="ayuda-pasos">
                          {articulo.pasos.map((paso) => (
                            <li key={paso}>{paso}</li>
                          ))}
                        </ol>
                      )}
                      {articulo.contenido.map((parrafo) => (
                        <p key={parrafo} className="ayuda-parrafo">
                          {parrafo}
                        </p>
                      ))}
                      {capturasVisibles.length > 0 && (
                        <div className="ayuda-capturas">
                          {capturasVisibles.map((captura) => (
                            <figure key={captura.src} className="ayuda-captura">
                              <button
                                type="button"
                                className="ayuda-captura-btn"
                                onClick={() => setCapturaActiva(captura)}
                                aria-label={`Ampliar captura: ${captura.pie}`}
                              >
                                <img
                                  src={captura.src}
                                  alt={captura.alt}
                                  loading="lazy"
                                  onError={() => marcarFallida(captura.src)}
                                />
                              </button>
                              <figcaption>{captura.pie}</figcaption>
                            </figure>
                          ))}
                        </div>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {novedades.length > 0 && (
        <section className="card ayuda-seccion" aria-labelledby="ayuda-novedades-titulo">
          <h2 id="ayuda-novedades-titulo">Novedades</h2>
          <ul className="ayuda-novedades">
            {novedades.map((n) => (
              <li key={`${n.fecha}-${n.titulo}`}>
                <time className="badge b-gry" dateTime={n.fecha}>
                  {formatearFechaNovedad(n.fecha)}
                </time>
                <div>
                  <strong>{n.titulo}</strong>
                  <p className="sub">{n.resumen}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {soporte && (
        <section className="card ayuda-soporte" aria-labelledby="ayuda-soporte-titulo">
          <div className="ayuda-soporte-texto">
            <h2 id="ayuda-soporte-titulo">Soporte e incidencias</h2>
            <p>
              <strong>{soporte.canal}.</strong> {soporte.indicaciones}
            </p>
            <dl className="ayuda-contexto">
              <div>
                <dt>Aplicación</dt>
                <dd>{aplicacion}</dd>
              </div>
              {(etiquetaRol || rol) && (
                <div>
                  <dt>Perfil</dt>
                  <dd>{etiquetaRol ?? rol}</dd>
                </div>
              )}
              {rutaOrigen && (
                <div>
                  <dt>Pantalla consultada</dt>
                  <dd>{rutaOrigen}</dd>
                </div>
              )}
            </dl>
          </div>
          {soporte.enlacePropuestas && (
            <a className="btn" href={soporte.enlacePropuestas.destino}>
              <Trazo d={TRAZOS_COMUNES.bulb} tam="sm" />
              <span>{soporte.enlacePropuestas.texto}</span>
            </a>
          )}
        </section>
      )}

      <dialog
        ref={visorRef}
        className="ayuda-visor"
        aria-label={capturaActiva?.pie ?? "Vista ampliada de captura"}
        onClose={() => setCapturaActiva(null)}
      >
        {capturaActiva && (
          <div className="ayuda-visor-contenido">
            <div className="ayuda-visor-cab">
              <p>{capturaActiva.pie}</p>
              <button
                type="button"
                className="ayuda-cerrar"
                onClick={() => setCapturaActiva(null)}
                title="Cerrar vista ampliada (Escape)"
              >
                <Trazo d={TRAZOS_COMUNES.x} tam="sm" />
                <span className="sr">Cerrar vista ampliada</span>
              </button>
            </div>
            <img src={capturaActiva.src} alt={capturaActiva.alt} />
          </div>
        )}
      </dialog>
    </div>
  );
}
