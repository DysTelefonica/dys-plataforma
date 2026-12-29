import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import type { RiesgoOferta } from "../shared/proyecto";
import { ErrorApi, fetchDatosProyecto } from "./api";

type PestanaProyecto = "generales" | "responsables" | "oferta" | "suministradores";

const PESTANAS: readonly { id: PestanaProyecto; etiqueta: string }[] = [
  { id: "generales", etiqueta: "Datos generales" },
  { id: "responsables", etiqueta: "Responsables" },
  { id: "oferta", etiqueta: "Riesgos de oferta" },
  { id: "suministradores", etiqueta: "Suministradores" },
];

export function DatosProyecto() {
  const { id } = useParams();
  const idProyecto = Number(id);
  const valido = Number.isInteger(idProyecto) && idProyecto > 0;
  const [pestana, setPestana] = useState<PestanaProyecto>("generales");
  const [riesgoSeleccionadoId, setRiesgoSeleccionadoId] = useState<number | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["datos-proyecto", idProyecto],
    queryFn: ({ signal }) => fetchDatosProyecto(idProyecto, signal),
    enabled: valido,
  });

  if (!valido) {
    return (
      <div className="gestiones-page">
        <p className="note amb" role="alert">
          El identificador de gestión de riesgo no es válido.
        </p>
        <p>
          <Link to="/gestiones">Volver a Gestiones de riesgo</Link>
        </p>
      </div>
    );
  }

  const estadoError = error instanceof ErrorApi ? error.estado : undefined;
  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se han podido cargar los datos del proyecto.";

  const riesgoSeleccionado: RiesgoOferta | null =
    data && data.riesgosOferta.length > 0
      ? (data.riesgosOferta.find((r) => r.idRiesgoExt === riesgoSeleccionadoId) ??
        data.riesgosOferta[0] ??
        null)
      : null;

  const dg = data?.datosGenerales;
  const codigoProyecto = dg?.codExp ?? `Proyecto ${idProyecto}`;

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <nav className="crumb" aria-label="Ruta de navegación">
            <Link to="/gestiones">Gestiones de riesgo</Link>
            <span aria-hidden="true">›</span>
            <Link to={`/gestiones/${idProyecto}/arbol`}>{codigoProyecto}</Link>
            <span aria-hidden="true">›</span>
            <span className="cur">Datos del proyecto</span>
          </nav>
          <h1>Datos del proyecto</h1>
          <p className="sub">
            {dg
              ? `${codigoProyecto} — ${dg.nombreProyecto} · Consulta en solo lectura para Calidad y Administración.`
              : "Información general del expediente, responsables, riesgos de oferta y suministradores."}
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn" to={`/gestiones/${idProyecto}/arbol`}>
            Volver al árbol
          </Link>
        </div>
      </header>

      {isLoading ? (
        <p role="status">Cargando datos del proyecto…</p>
      ) : error ? (
        <div className={`note ${estadoError === 403 ? "amb" : "red"}`} role="alert">
          <b>{mensajeError}</b>{" "}
          {estadoError !== 403 && estadoError !== 404 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
      ) : !data || !dg ? null : (
        <>
          <div
            className="proyecto-tabs"
            role="tablist"
            aria-label="Secciones de datos del proyecto"
          >
            {PESTANAS.map((tab) => {
              const activa = pestana === tab.id;
              const contador =
                tab.id === "responsables"
                  ? data.responsables.length
                  : tab.id === "oferta"
                    ? data.riesgosOferta.length
                    : tab.id === "suministradores"
                      ? data.suministradores.length
                      : null;
              return (
                <button
                  key={tab.id}
                  id={`tab-proyecto-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={activa}
                  aria-controls={`panel-proyecto-${tab.id}`}
                  className={`proyecto-tab${activa ? " activa" : ""}`}
                  onClick={() => setPestana(tab.id)}
                >
                  <span>{tab.etiqueta}</span>
                  {contador != null && <span className="cat-count">{contador}</span>}
                </button>
              );
            })}
          </div>

          {pestana === "generales" && (
            <div
              id="panel-proyecto-generales"
              role="tabpanel"
              aria-labelledby="tab-proyecto-generales"
              className="tareas-grupos"
            >
              <section className="sec-box">
                <h3>Identificación y expediente</h3>
                <dl className="kv three">
                  <div className="kv-item">
                    <dt>Código de expediente</dt>
                    <dd>{dg.codExp ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Nombre del proyecto</dt>
                    <dd>{dg.nombreProyecto}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Código de documento</dt>
                    <dd>{dg.codigoDocumento ?? "—"}</dd>
                  </div>
                  <div className="kv-item full">
                    <dt>Título del expediente</dt>
                    <dd>{dg.titulo ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Jurídica</dt>
                    <dd>{dg.juridica ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Cliente</dt>
                    <dd>{dg.cliente ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Responsable de Calidad</dt>
                    <dd>{dg.responsableCalidad ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Correo RAC</dt>
                    <dd>{dg.correoRac ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Indicadores del proyecto</dt>
                    <dd className="det-badges">
                      <span className={`gr-badge ${dg.enUte ? "info" : "neu"}`}>
                        {dg.enUte ? "En UTE: Sí" : "En UTE: No"}
                      </span>
                      <span className={`gr-badge ${dg.paraInformeAvisos ? "ok" : "neu"}`}>
                        {dg.paraInformeAvisos ? "Informe de avisos: Sí" : "Informe de avisos: No"}
                      </span>
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="sec-box">
                <h3>Fechas contractuales y publicación</h3>
                <dl className="kv three">
                  <div className="kv-item">
                    <dt>Inicio de contrato</dt>
                    <dd>{dg.fechaInicioContrato ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fin de contrato</dt>
                    <dd>{dg.fechaFinContrato ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha de cierre</dt>
                    <dd>{dg.fechaCierre ?? "Abierto"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha máxima próxima publicación</dt>
                    <dd>{dg.fechaMaxProximaPublicacion ?? "—"}</dd>
                  </div>
                </dl>
              </section>

              <section className="sec-box">
                <h3>Firmas del documento</h3>
                <dl className="kv three">
                  <div className="kv-item">
                    <dt>Elaborado</dt>
                    <dd>{dg.elaborado ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Revisado</dt>
                    <dd>{dg.revisado ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Aprobado</dt>
                    <dd>{dg.aprobado ?? "—"}</dd>
                  </div>
                </dl>
              </section>
            </div>
          )}

          {pestana === "responsables" && (
            <div
              id="panel-proyecto-responsables"
              role="tabpanel"
              aria-labelledby="tab-proyecto-responsables"
            >
              {data.responsables.length === 0 ? (
                <div className="empty-box" role="status">
                  <p>
                    <b>No constan responsables asignados al expediente de este proyecto.</b>
                  </p>
                </div>
              ) : (
                <section className="tabla-bloque" aria-label="Responsables del proyecto">
                  <div className="tabla-wrap">
                    <table className="tabla-datos">
                      <thead>
                        <tr>
                          <th scope="col">Responsable</th>
                          <th scope="col">Jefe de proyecto</th>
                          <th scope="col">Preventa</th>
                          <th scope="col">Correo siempre</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.responsables.map((r) => (
                          <tr key={r.nombre}>
                            <td>
                              <strong>{r.nombre}</strong>
                            </td>
                            <td>
                              <span className={`gr-badge ${r.esJefeProyecto ? "info" : "neu"}`}>
                                {r.esJefeProyecto ? "Sí" : "No"}
                              </span>
                            </td>
                            <td>
                              <span className={`gr-badge ${r.esPreventa ? "info" : "neu"}`}>
                                {r.esPreventa ? "Sí" : "No"}
                              </span>
                            </td>
                            <td>
                              <span className={`gr-badge ${r.correoSiempre ? "ok" : "neu"}`}>
                                {r.correoSiempre ? "Sí" : "No"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}

          {pestana === "oferta" && (
            <div
              id="panel-proyecto-oferta"
              role="tabpanel"
              aria-labelledby="tab-proyecto-oferta"
              className="tareas-grupos"
            >
              {data.riesgosOferta.length === 0 ? (
                <div className="empty-box" role="status">
                  <p>
                    <b>No constan riesgos de oferta registrados en este proyecto.</b>
                  </p>
                </div>
              ) : (
                <>
                  <section className="tabla-bloque" aria-label="Listado de riesgos de oferta">
                    <p className="sub">
                      Seleccione un riesgo de oferta para consultar su detalle completo y, si ha
                      sido trasladado, acceder directamente a su ficha.
                    </p>
                    <div className="tabla-wrap">
                      <table className="tabla-datos">
                        <thead>
                          <tr>
                            <th scope="col">Código</th>
                            <th scope="col">Edición</th>
                            <th scope="col">Origen</th>
                            <th scope="col">Descripción</th>
                            <th scope="col">Estado</th>
                            <th scope="col">Detalle</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.riesgosOferta.map((r) => {
                            const seleccionado = riesgoSeleccionado?.idRiesgoExt === r.idRiesgoExt;
                            return (
                              <tr
                                key={r.idRiesgoExt}
                                className={seleccionado ? "fila-seleccionada" : undefined}
                              >
                                <td>
                                  <strong>{r.codRiesgo ?? `OF-${r.idRiesgoExt}`}</strong>
                                </td>
                                <td>{r.edicion != null ? `Ed. ${r.edicion}` : "—"}</td>
                                <td>{r.origen ?? "—"}</td>
                                <td>{r.descripcion ?? "—"}</td>
                                <td>
                                  {r.idRiesgoTrasladado != null ? (
                                    <span className="gr-badge ok">
                                      Trasladado
                                      {r.codigoRiesgoTrasladado
                                        ? ` (${r.codigoRiesgoTrasladado})`
                                        : ""}
                                    </span>
                                  ) : r.trasladar ? (
                                    <span className="gr-badge info">Pendiente de traslado</span>
                                  ) : (
                                    <span className="gr-badge neu">No integrado</span>
                                  )}
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className={`btn tarea-accion${seleccionado ? " pri" : ""}`}
                                    aria-pressed={seleccionado}
                                    onClick={() => setRiesgoSeleccionadoId(r.idRiesgoExt)}
                                  >
                                    {seleccionado ? "Seleccionado" : "Ver detalle"}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {riesgoSeleccionado && (
                    <section
                      className="sec-box"
                      aria-label="Detalle del riesgo de oferta seleccionado"
                    >
                      <div className="det-head">
                        <div>
                          <h2>
                            {riesgoSeleccionado.codRiesgo ?? `OF-${riesgoSeleccionado.idRiesgoExt}`}
                            {riesgoSeleccionado.edicion != null
                              ? ` · Ed. ${riesgoSeleccionado.edicion}`
                              : ""}
                          </h2>
                          <p className="det-sub">
                            {riesgoSeleccionado.origen
                              ? `Origen: ${riesgoSeleccionado.origen}`
                              : "Riesgo procedente de oferta"}
                          </p>
                        </div>
                        {riesgoSeleccionado.idRiesgoTrasladado != null && (
                          <Link
                            className="btn pri"
                            to={`/gestiones/${idProyecto}/riesgos/${riesgoSeleccionado.idRiesgoTrasladado}`}
                          >
                            Ir al riesgo trasladado
                            {riesgoSeleccionado.codigoRiesgoTrasladado
                              ? ` (${riesgoSeleccionado.codigoRiesgoTrasladado})`
                              : ""}
                          </Link>
                        )}
                      </div>
                      <dl className="kv three">
                        <div className="kv-item full">
                          <dt>Descripción</dt>
                          <dd>{riesgoSeleccionado.descripcion ?? "—"}</dd>
                        </div>
                        <div className="kv-item full">
                          <dt>Causa raíz</dt>
                          <dd>{riesgoSeleccionado.causaRaiz ?? "—"}</dd>
                        </div>
                        <div className="kv-item">
                          <dt>Fecha detectado</dt>
                          <dd>{riesgoSeleccionado.fechaDetectado ?? "—"}</dd>
                        </div>
                        <div className="kv-item">
                          <dt>Código de biblioteca</dt>
                          <dd>{riesgoSeleccionado.codRiesgoBiblioteca ?? "—"}</dd>
                        </div>
                        <div className="kv-item">
                          <dt>Marcado para trasladar</dt>
                          <dd>{riesgoSeleccionado.trasladar ? "Sí" : "No"}</dd>
                        </div>
                        <div className="kv-item full">
                          <dt>Motivo de no integración</dt>
                          <dd>{riesgoSeleccionado.motivoNoIntegrado ?? "—"}</dd>
                        </div>
                      </dl>
                    </section>
                  )}
                </>
              )}
            </div>
          )}

          {pestana === "suministradores" && (
            <div
              id="panel-proyecto-suministradores"
              role="tabpanel"
              aria-labelledby="tab-proyecto-suministradores"
            >
              {data.suministradores.length === 0 ? (
                <div className="empty-box" role="status">
                  <p>
                    <b>No constan suministradores asociados a las ediciones de este proyecto.</b>
                  </p>
                </div>
              ) : (
                <section className="tabla-bloque" aria-label="Listado de suministradores">
                  <div className="tabla-wrap">
                    <table className="tabla-datos">
                      <thead>
                        <tr>
                          <th scope="col">Edición</th>
                          <th scope="col">Suministrador</th>
                          <th scope="col">CIF</th>
                          <th scope="col">Anexo asociado</th>
                          <th scope="col">Evidencias</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.suministradores.map((s) => (
                          <tr key={s.id}>
                            <td>
                              {s.edicion != null ? (
                                <span className="gr-badge info">Ed. {s.edicion}</span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td>
                              <strong>{s.nombre}</strong>
                            </td>
                            <td>{s.cif ?? "—"}</td>
                            <td>
                              {s.anexoTitulo || s.anexoArchivo ? (
                                <>
                                  <span>{s.anexoTitulo ?? s.anexoArchivo}</span>
                                  {s.anexoTitulo && s.anexoArchivo && (
                                    <span className="tabla-sub">{s.anexoArchivo}</span>
                                  )}
                                </>
                              ) : (
                                "Sin anexo"
                              )}
                            </td>
                            <td>
                              <div className="det-badges">
                                {s.evidenciaUte && (
                                  <span className="gr-badge info">Evidencia UTE</span>
                                )}
                                {s.evidenciaSuministrador && (
                                  <span className="gr-badge ok">Evidencia suministrador</span>
                                )}
                                {!s.evidenciaUte && !s.evidenciaSuministrador && (
                                  <span className="gr-badge neu">Sin evidencia</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
