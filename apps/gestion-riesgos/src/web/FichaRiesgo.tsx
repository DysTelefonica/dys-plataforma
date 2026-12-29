import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import type { Me } from "../shared/me";
import { ErrorApi, eliminarRiesgo, fetchFichaRiesgo, fetchOpcionesRiesgo } from "./api";
import { FormularioRiesgo, invalidarCachesRiesgo } from "./FormularioRiesgo";

export function FichaRiesgo({ me }: { me: Me }) {
  const { id, riesgoId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const idProyecto = Number(id);
  const idRiesgo = Number(riesgoId);
  const valido =
    Number.isInteger(idProyecto) && idProyecto > 0 && Number.isInteger(idRiesgo) && idRiesgo > 0;

  const estadoNav = location.state as { mensaje?: string } | null;
  const [editando, setEditando] = useState(false);
  const [confirmarEliminar, setConfirmarEliminar] = useState(false);
  const [mensajeAccion, setMensajeAccion] = useState<string | null>(estadoNav?.mensaje ?? null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["ficha-riesgo", idProyecto, idRiesgo],
    queryFn: ({ signal }) => fetchFichaRiesgo(idProyecto, idRiesgo, signal),
    enabled: valido,
  });

  const { data: opciones } = useQuery({
    queryKey: ["opciones-riesgo", idProyecto],
    queryFn: ({ signal }) => fetchOpcionesRiesgo(idProyecto, signal),
    enabled: valido,
    retry: false,
  });

  const mutacionEliminar = useMutation({
    mutationFn: () => eliminarRiesgo(idProyecto, idRiesgo),
    onSuccess: () => {
      invalidarCachesRiesgo(queryClient, idProyecto, idRiesgo);
      void navigate(`/gestiones/${idProyecto}/arbol`, {
        state: { mensaje: `Riesgo ${data?.riesgo.codigo ?? ""} eliminado correctamente.` },
      });
    },
    onError: (err) => {
      setConfirmarEliminar(false);
      setErrorAccion(
        err instanceof ErrorApi && err.texto ? err.texto : "No se ha podido eliminar el riesgo.",
      );
    },
  });

  if (!valido) {
    return (
      <div className="gestiones-page">
        <p className="note amb" role="alert">
          El identificador de gestión o de riesgo no es válido.
        </p>
        <p>
          <Link to="/gestiones">Volver a Gestiones de riesgo</Link>
        </p>
      </div>
    );
  }

  if (isLoading) {
    return <p role="status">Cargando ficha completa del riesgo…</p>;
  }

  if (error || !data) {
    const mensaje =
      error instanceof ErrorApi && error.texto
        ? error.texto
        : "No se ha podido cargar la ficha completa del riesgo.";
    const estado = error instanceof ErrorApi ? error.estado : undefined;
    return (
      <div className="gestiones-page">
        <div className={`note ${estado === 403 ? "amb" : "red"}`} role="alert">
          <b>{mensaje}</b>{" "}
          {estado !== 403 && estado !== 404 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
        <p>
          <Link to={`/gestiones/${idProyecto}/arbol`}>Volver al árbol de riesgos</Link>
        </p>
      </div>
    );
  }

  const { proyecto, edicion, riesgo, planes, materializaciones, ncsVinculadas, anexos, historico } =
    data;

  const puedeEditarRiesgo =
    !me.suplantacion &&
    !edicion.publicada &&
    !proyecto.cerrado &&
    Boolean(opciones?.puedeEditar) &&
    opciones?.idEdicionActiva === edicion.idEdicion;
  const puedeEliminarRiesgo =
    puedeEditarRiesgo && Boolean(opciones?.riesgosEliminablesIds.includes(riesgo.idRiesgo));

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <nav className="crumb" aria-label="Ruta de navegación">
            <Link to="/gestiones">Gestiones de riesgo</Link>
            <span aria-hidden="true">›</span>
            <Link to={`/gestiones/${proyecto.idProyecto}/arbol?edicion=${edicion.edicion}`}>
              {proyecto.proyecto} · Ed. {edicion.edicion}
            </Link>
            <span aria-hidden="true">›</span>
            <span className="cur">Ficha {riesgo.codigo}</span>
          </nav>
          <h1>
            {riesgo.codigo} · {riesgo.descripcion || "Sin descripción"}
          </h1>
          <p className="sub">
            {proyecto.proyecto} — {proyecto.nombreProyecto} · Edición {edicion.edicion} (
            {edicion.publicada
              ? "Publicada · Solo lectura"
              : puedeEditarRiesgo
                ? "Activa · Editable"
                : "Activa · Solo lectura"}
            )
          </p>
          <div className="det-badges">
            <span className={`gr-badge ${riesgo.retirado ? "warn" : "info"}`}>{riesgo.estado}</span>
            {riesgo.priorizacion != null && (
              <span className="gr-badge neu">Prioridad #{riesgo.priorizacion}</span>
            )}
            {riesgo.esAlto && <span className="gr-badge warn">Riesgo alto / muy alto</span>}
            {riesgo.esPrincipal && <span className="gr-badge neu">Riesgo principal</span>}
            {riesgo.riesgoPendienteRetipificacion && (
              <span className="gr-badge warn">Pendiente de retipificación</span>
            )}
            {riesgo.retiradoSinVisar && (
              <span className="gr-badge warn">Riesgo retirado sin visar</span>
            )}
            <span className={`gr-badge ${riesgo.incompleto ? "err" : "ok"}`}>
              {riesgo.incompleto ? "Bloquea publicación" : "Listo para publicar"}
            </span>
          </div>
        </div>
        <div className="page-actions">
          {puedeEditarRiesgo && (
            <button
              type="button"
              className="btn pri"
              onClick={() => {
                setMensajeAccion(null);
                setErrorAccion(null);
                setConfirmarEliminar(false);
                setEditando((v) => !v);
              }}
            >
              {editando ? "Ver ficha" : "Editar riesgo"}
            </button>
          )}
          {puedeEliminarRiesgo && (
            <button
              type="button"
              className="btn dng-outline"
              onClick={() => {
                setErrorAccion(null);
                setConfirmarEliminar(true);
              }}
            >
              Eliminar riesgo
            </button>
          )}
          <Link
            className="btn"
            to={`/gestiones/${proyecto.idProyecto}/arbol?edicion=${edicion.edicion}`}
          >
            Volver al árbol
          </Link>
          <Link
            className="btn"
            to={`/gestiones/${proyecto.idProyecto}/anexos?edicionId=${edicion.idEdicion}&riesgoId=${riesgo.idRiesgo}`}
          >
            Anexos ({anexos.length})
          </Link>
          <Link className="btn" to={`/gestiones/${proyecto.idProyecto}/cambios`}>
            Control de cambios
          </Link>
        </div>
      </header>

      {mensajeAccion && (
        <p className="note ok" role="status">
          {mensajeAccion}
        </p>
      )}

      {errorAccion && (
        <p className="note red" role="alert">
          <b>{errorAccion}</b>
        </p>
      )}

      {confirmarEliminar && (
        <div
          className="confirm-box"
          role="alertdialog"
          aria-label="Confirmar eliminación de riesgo"
        >
          <p>
            <b>¿Desea eliminar el riesgo {riesgo.codigo}?</b> Se eliminarán también sus planes,
            acciones y anexos vinculados. Esta acción no se puede deshacer.
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn dng"
              disabled={mutacionEliminar.isPending}
              onClick={() => mutacionEliminar.mutate()}
            >
              {mutacionEliminar.isPending ? "Eliminando…" : "Confirmar eliminación"}
            </button>
            <button type="button" className="btn" onClick={() => setConfirmarEliminar(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {editando && opciones && (
        <section className="sec-box" aria-label="Editor de riesgo">
          <FormularioRiesgo
            idProyecto={idProyecto}
            opciones={opciones}
            riesgoExistente={riesgo}
            onGuardado={(res) => {
              setEditando(false);
              setMensajeAccion(`Riesgo ${res.codigoRiesgo} actualizado correctamente.`);
            }}
            onCancelar={() => setEditando(false)}
          />
        </section>
      )}

      <nav className="ficha-nav" aria-label="Apartados de la ficha del riesgo">
        <a className="ficha-nav-link" href="#identificacion">
          1. Identificación y valoración
        </a>
        <a className="ficha-nav-link" href="#planes">
          2. Planes y acciones ({planes.length})
        </a>
        <a className="ficha-nav-link" href="#aceptacion">
          3. Aceptación, retirada y materializaciones (
          {materializaciones.length + ncsVinculadas.length})
        </a>
        <a className="ficha-nav-link" href="#anexos">
          4. Anexos ({anexos.length})
        </a>
        <a className="ficha-nav-link" href="#historico">
          5. Histórico de estados ({historico.length})
        </a>
      </nav>

      {riesgo.incompleto && riesgo.motivoIncompleto && (
        <div className="alert-box err" role="status">
          <span>
            <strong>Publicabilidad:</strong> {riesgo.motivoIncompleto}
          </span>
        </div>
      )}

      <section id="identificacion" className="sec-box" aria-labelledby="tit-identificacion">
        <h2 id="tit-identificacion">1. Identificación y valoración</h2>
        <dl className="kv three">
          <div className="kv-item">
            <dt>Código</dt>
            <dd>{riesgo.codigo}</dd>
          </div>
          <div className="kv-item">
            <dt>Código único</dt>
            <dd>{riesgo.codigoUnico}</dd>
          </div>
          <div className="kv-item">
            <dt>Prioridad</dt>
            <dd>{riesgo.priorizacion ?? "Sin asignar"}</dd>
          </div>
          <div className="kv-item">
            <dt>Origen</dt>
            <dd>{riesgo.origen ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Código de biblioteca</dt>
            <dd>{riesgo.codigoBiblioteca ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Estado y fecha</dt>
            <dd>
              {riesgo.estado}
              {riesgo.fechaEstado ? ` (${riesgo.fechaEstado})` : ""}
            </dd>
          </div>
          <div className="kv-item full">
            <dt>Descripción</dt>
            <dd>{riesgo.descripcion || "—"}</dd>
          </div>
          <div className="kv-item full">
            <dt>Causa raíz</dt>
            <dd>{riesgo.causaRaiz ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Impacto en plazo</dt>
            <dd>{riesgo.plazo ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Impacto en calidad</dt>
            <dd>{riesgo.calidad ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Impacto en coste</dt>
            <dd>{riesgo.coste ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Impacto global</dt>
            <dd>{riesgo.impactoGlobal ?? "Sin valorar"}</dd>
          </div>
          <div className="kv-item">
            <dt>Vulnerabilidad</dt>
            <dd>{riesgo.vulnerabilidad ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Valoración</dt>
            <dd>{riesgo.valoracion ?? "Sin valorar"}</dd>
          </div>
          <div className="kv-item">
            <dt>Estrategia de mitigación</dt>
            <dd>{riesgo.mitigacion ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Contingencia</dt>
            <dd>
              {riesgo.contingencia ?? "—"}
              {riesgo.requierePlanContingencia ? " (requiere plan)" : ""}
            </dd>
          </div>
          <div className="kv-item">
            <dt>Detección</dt>
            <dd>
              {[riesgo.detectadoPor, riesgo.entidadDetecta, riesgo.fechaDetectado]
                .filter(Boolean)
                .join(" · ") || "—"}
            </dd>
          </div>
        </dl>
      </section>

      <section id="planes" className="sec-box" aria-labelledby="tit-planes">
        <h2 id="tit-planes">2. Planes de mitigación y contingencia</h2>
        {planes.length === 0 ? (
          <p className="sub">
            Este riesgo no tiene planes de mitigación ni de contingencia asociados.
          </p>
        ) : (
          <div className="planes-lista">
            {planes.map((plan) => (
              <article key={plan.id} className="plan-card">
                <header className="plan-head">
                  <div>
                    <h3>
                      {plan.codigo} ·{" "}
                      {plan.tipo === "PM" ? "Plan de Mitigación" : "Plan de Contingencia"}
                    </h3>
                    <p className="sub">{plan.disparador || "Sin disparador definido"}</p>
                  </div>
                  <div className="det-badges">
                    <span className={`gr-badge ${plan.tipo === "PM" ? "info" : "orc"}`}>
                      {plan.tipo}
                    </span>
                    <span className="gr-badge neu">{plan.estado ?? "Sin estado"}</span>
                    {plan.incompleto && (
                      <span className="gr-badge err">Sin acciones (bloquea publicación)</span>
                    )}
                  </div>
                </header>
                <dl className="kv">
                  <div className="kv-item">
                    <dt>Fecha de activación</dt>
                    <dd>{plan.fechaActivacion ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha de desactivación</dt>
                    <dd>{plan.fechaDesactivacion ?? "—"}</dd>
                  </div>
                </dl>
                {plan.acciones.length === 0 ? (
                  <p className="sub">No constan acciones registradas en este plan.</p>
                ) : (
                  <div className="tabla-wrap">
                    <table className="hist">
                      <thead>
                        <tr>
                          <th scope="col">Código</th>
                          <th scope="col">Acción</th>
                          <th scope="col">Responsable</th>
                          <th scope="col">Inicio</th>
                          <th scope="col">Fin prevista</th>
                          <th scope="col">Fin real</th>
                          <th scope="col">Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {plan.acciones.map((a) => (
                          <tr key={a.id}>
                            <td>{a.codigo}</td>
                            <td>{a.descripcion || "—"}</td>
                            <td>{a.responsable ?? "—"}</td>
                            <td>{a.fechaInicio ?? "—"}</td>
                            <td>
                              {a.fechaFinPrevista ?? "—"}
                              {a.vencida && (
                                <span className="tabla-sub">Fecha prevista superada</span>
                              )}
                            </td>
                            <td>{a.fechaFinReal ?? "—"}</td>
                            <td>{a.estado ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section id="aceptacion" className="sec-box" aria-labelledby="tit-aceptacion">
        <h2 id="tit-aceptacion">3. Aceptación, retirada y materializaciones</h2>
        <dl className="kv">
          <div className="kv-item">
            <dt>Fecha de materialización</dt>
            <dd>{riesgo.fechaMaterializado ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Fecha de cierre</dt>
            <dd>{riesgo.fechaCerrado ?? "—"}</dd>
          </div>
          <div className="kv-item full">
            <dt>Justificación de aceptación</dt>
            <dd>{riesgo.justificacionAceptacion ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Fecha solicitud / aprobación aceptación</dt>
            <dd>
              {[
                riesgo.fechaJustificacionAceptacion &&
                  `Solicitud: ${riesgo.fechaJustificacionAceptacion}`,
                riesgo.fechaAprobacionAceptacion && `Aprobada: ${riesgo.fechaAprobacionAceptacion}`,
                riesgo.fechaRechazoAceptacion && `Rechazada: ${riesgo.fechaRechazoAceptacion}`,
              ]
                .filter(Boolean)
                .join(" · ") || "—"}
            </dd>
          </div>
          <div className="kv-item">
            <dt>Fecha retirada</dt>
            <dd>{riesgo.fechaRetirado ?? "—"}</dd>
          </div>
          <div className="kv-item full">
            <dt>Justificación de retirada</dt>
            <dd>{riesgo.justificacionRetiro ?? "—"}</dd>
          </div>
          <div className="kv-item full">
            <dt>Visado de retirada por Calidad</dt>
            <dd>
              {[
                riesgo.fechaJustificacionRetiro && `Solicitud: ${riesgo.fechaJustificacionRetiro}`,
                riesgo.fechaAprobacionRetiro && `Aprobada: ${riesgo.fechaAprobacionRetiro}`,
                riesgo.fechaRechazoRetiro && `Rechazada: ${riesgo.fechaRechazoRetiro}`,
              ]
                .filter(Boolean)
                .join(" · ") || "—"}
            </dd>
          </div>
        </dl>

        <h3>Materializaciones registradas</h3>
        {materializaciones.length === 0 ? (
          <p className="sub">No constan materializaciones registradas para este riesgo.</p>
        ) : (
          <div className="tabla-wrap">
            <table className="hist">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Edición</th>
                  <th scope="col">Materialización</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Para NC</th>
                  <th scope="col">NC vinculada</th>
                  <th scope="col">Fecha decisión</th>
                </tr>
              </thead>
              <tbody>
                {materializaciones.map((m) => (
                  <tr key={m.id}>
                    <td>{m.fecha ?? "—"}</td>
                    <td>{m.edicion != null ? `Ed. ${m.edicion}` : `ID ${m.idEdicion}`}</td>
                    <td>{m.esMaterializacion ? "Sí" : "No"}</td>
                    <td>{m.estado ?? "—"}</td>
                    <td>{m.paraNc ? "Sí" : "No"}</td>
                    <td>{m.idNc != null ? `NC #${m.idNc}` : "—"}</td>
                    <td>{m.fechaDecision ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h3>No conformidades vinculadas</h3>
        {ncsVinculadas.length === 0 ? (
          <p className="sub">No existen no conformidades vinculadas directamente a este riesgo.</p>
        ) : (
          <div className="tabla-wrap">
            <table className="hist">
              <thead>
                <tr>
                  <th scope="col">NC</th>
                  <th scope="col">Fecha de registro</th>
                  <th scope="col">Propuesta para NC</th>
                  <th scope="col">Fecha de decisión</th>
                </tr>
              </thead>
              <tbody>
                {ncsVinculadas.map((n) => (
                  <tr key={n.id}>
                    <td>{n.idNc != null ? `NC #${n.idNc}` : "Pendiente de asignar"}</td>
                    <td>{n.fechaRegistro ?? "—"}</td>
                    <td>{n.paraNc ? "Sí" : "No"}</td>
                    <td>{n.fechaDecision ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section id="anexos" className="sec-box" aria-labelledby="tit-anexos">
        <h2 id="tit-anexos">4. Anexos del riesgo</h2>
        {anexos.length === 0 ? (
          <p className="sub">Este riesgo no tiene anexos adjuntos.</p>
        ) : (
          <div className="tabla-wrap">
            <table className="hist">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Título</th>
                  <th scope="col">Archivo</th>
                  <th scope="col">Evidencias</th>
                </tr>
              </thead>
              <tbody>
                {anexos.map((a) => (
                  <tr key={a.idAnexo}>
                    <td>{a.fechaAnexo ?? "—"}</td>
                    <td>{a.titulo}</td>
                    <td>{a.nombreArchivo ?? "—"}</td>
                    <td>
                      <div className="det-badges">
                        {a.evidenciaUte && <span className="gr-badge ok">Evidencia UTE</span>}
                        {a.evidenciaSuministrador && (
                          <span className="gr-badge info">Evidencia suministrador</span>
                        )}
                        {!a.evidenciaUte && !a.evidenciaSuministrador && (
                          <span className="sub">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section id="historico" className="sec-box" aria-labelledby="tit-historico">
        <h2 id="tit-historico">5. Histórico de estados</h2>
        {historico.length === 0 ? (
          <p className="sub">Sin histórico de ediciones anteriores.</p>
        ) : (
          <div className="tabla-wrap">
            <table className="hist">
              <thead>
                <tr>
                  <th scope="col">Edición</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Valoración</th>
                </tr>
              </thead>
              <tbody>
                {historico.map((h) => (
                  <tr key={`${h.edicion}-${h.estado}`}>
                    <td>Ed. {h.edicion}</td>
                    <td>{h.fecha ?? "—"}</td>
                    <td>{h.estado}</td>
                    <td>{h.valoracion ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
