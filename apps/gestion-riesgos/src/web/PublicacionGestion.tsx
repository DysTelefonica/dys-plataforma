import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import {
  type EstadoPropuesta,
  EXTENSIONES_ANEXO,
  type SuministradorPublicacion,
  type TipoEventoLogPublicacion,
} from "../shared/anexos-publicacion";
import type { Me } from "../shared/me";
import {
  ErrorApi,
  eliminarEvidenciaSuministrador,
  fetchPublicacionGestion,
  guardarNotasCalidadPublicacion,
  proponerPublicacion,
  publicarEdicion,
  quitarPropuestaPublicacion,
  rechazarPropuestaPublicacion,
  sincronizarSuministradoresPublicacion,
  subirEvidenciaSuministrador,
  subirEvidenciaUte,
  urlDescargarAnexo,
} from "./api";

type PestanaPublicacion =
  | "estado"
  | "publicabilidad"
  | "generales"
  | "ute"
  | "suministradores"
  | "notas"
  | "historial";

const ETIQUETA_ESTADO_PROPUESTA: Record<EstadoPropuesta, { texto: string; clase: string }> = {
  pendiente: { texto: "Sin proponer", clase: "neu" },
  propuesta: { texto: "Propuesta para publicar", clase: "info" },
  rechazada: { texto: "Propuesta rechazada", clase: "err" },
  publicada: { texto: "Publicada", clase: "ok" },
};

const ETIQUETA_EVENTO_LOG: Record<TipoEventoLogPublicacion, string> = {
  propuesta: "Propuesta de publicación",
  retirada_propuesta: "Retirada de propuesta",
  rechazo: "Rechazo de Calidad",
  publicacion: "Publicación ejecutada",
  registro: "Registro de publicación",
};

function leerEnteroPositivo(valor: string | null): number | undefined {
  if (!valor) return undefined;
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function PublicacionGestion({ me }: { me: Me }) {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const idProyecto = Number(id);
  const valido = Number.isInteger(idProyecto) && idProyecto > 0;
  const edicionId = leerEnteroPositivo(searchParams.get("edicionId"));

  const esCalidad = me.rol !== "tecnico";
  const modoConsulta = Boolean(me.suplantacion);

  const [pestana, setPestana] = useState<PestanaPublicacion>("estado");
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [erroresBloqueo, setErroresBloqueo] = useState<readonly string[]>([]);

  // Reject proposal form state (Calidad/Admin)
  const [mostrarRechazo, setMostrarRechazo] = useState(false);
  const [motivoRechazo, setMotivoRechazo] = useState("");

  // Quality notes state (Calidad/Admin)
  const [notasCalidad, setNotasCalidad] = useState("");
  const [notasModificadas, setNotasModificadas] = useState(false);

  // UTE evidence upload state
  const [ficheroUte, setFicheroUte] = useState<File | null>(null);
  const [confirmarReemplazoUte, setConfirmarReemplazoUte] = useState(false);
  const inputUteRef = useRef<HTMLInputElement | null>(null);

  // Supplier evidence upload/delete state
  const [sumSubiendoId, setSumSubiendoId] = useState<number | null>(null);
  const [ficheroSum, setFicheroSum] = useState<File | null>(null);
  const [sumPendienteEliminar, setSumPendienteEliminar] = useState<SuministradorPublicacion | null>(
    null,
  );

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["publicacion-gestion", idProyecto, edicionId ?? null],
    queryFn: ({ signal }) => fetchPublicacionGestion(idProyecto, edicionId, signal),
    enabled: valido,
  });

  useEffect(() => {
    if (data && !notasModificadas) {
      setNotasCalidad(data.edicion.notasCalidadParaPublicar ?? "");
    }
  }, [data, notasModificadas]);

  const invalidarPublicacion = () => {
    void queryClient.invalidateQueries({ queryKey: ["publicacion-gestion", idProyecto] });
    void queryClient.invalidateQueries({ queryKey: ["arbol-riesgos", idProyecto] });
    void queryClient.invalidateQueries({ queryKey: ["anexos-gestion", idProyecto] });
    void queryClient.invalidateQueries({ queryKey: ["tareas"] });
  };

  const limpiarMensajes = () => {
    setMensaje(null);
    setErrorAccion(null);
    setErroresBloqueo([]);
  };

  const mutacionProponer = useMutation({
    mutationFn: () => proponerPublicacion(idProyecto),
    onSuccess: (res) => {
      limpiarMensajes();
      setMensaje(
        `Propuesta de publicación registrada correctamente para la edición ${res.edicion}.`,
      );
      invalidarPublicacion();
    },
    onError: (err) => {
      setMensaje(null);
      if (err instanceof ErrorApi) {
        setErrorAccion(err.texto ?? "No se ha podido proponer la publicación.");
        if (err.errores && err.errores.length > 0) setErroresBloqueo(err.errores);
      } else {
        setErrorAccion("No se ha podido proponer la publicación.");
      }
    },
  });

  const mutacionQuitarPropuesta = useMutation({
    mutationFn: () => quitarPropuestaPublicacion(idProyecto),
    onSuccess: (res) => {
      limpiarMensajes();
      setMensaje(`Propuesta de publicación retirada de la edición ${res.edicion}.`);
      invalidarPublicacion();
    },
    onError: (err) => {
      setMensaje(null);
      setErrorAccion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido retirar la propuesta de publicación.",
      );
    },
  });

  const mutacionPublicar = useMutation({
    mutationFn: (marcaUltimaEdicion: boolean) => publicarEdicion(idProyecto, marcaUltimaEdicion),
    onSuccess: (res) => {
      limpiarMensajes();
      const mensajePublicacion = res.nuevaEdicion
        ? `Publicación de la edición ${res.edicion} ejecutada correctamente. Se ha creado la edición ${res.nuevaEdicion.edicion}.`
        : `Publicación de la edición ${res.edicion} ejecutada correctamente. La gestión de riesgo queda cerrada.`;
      setMensaje(mensajePublicacion);
      invalidarPublicacion();
    },
    onError: (err) => {
      setMensaje(null);
      if (err instanceof ErrorApi) {
        setErrorAccion(err.texto ?? "No se ha podido ejecutar la publicación de la edición.");
        if (err.errores && err.errores.length > 0) {
          setErroresBloqueo(err.errores);
          setPestana("publicabilidad");
        }
      } else {
        setErrorAccion("No se ha podido ejecutar la publicación de la edición.");
      }
    },
  });

  const mutacionRechazar = useMutation({
    mutationFn: (motivo: string) => rechazarPropuestaPublicacion(idProyecto, { motivo }),
    onSuccess: (res) => {
      limpiarMensajes();
      setMostrarRechazo(false);
      setMotivoRechazo("");
      setMensaje(`Propuesta de la edición ${res.edicion} rechazada y registrada en el historial.`);
      invalidarPublicacion();
    },
    onError: (err) => {
      setMensaje(null);
      setErrorAccion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido rechazar la propuesta de publicación.",
      );
    },
  });

  const mutacionNotas = useMutation({
    mutationFn: (notas: string) => guardarNotasCalidadPublicacion(idProyecto, { notas }),
    onSuccess: () => {
      limpiarMensajes();
      setNotasModificadas(false);
      setMensaje("Notas de Calidad guardadas correctamente.");
      invalidarPublicacion();
    },
    onError: (err) => {
      setMensaje(null);
      setErrorAccion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se han podido guardar las notas de Calidad.",
      );
    },
  });

  const mutacionSubirUte = useMutation({
    mutationFn: ({ fichero, reemplazar }: { fichero: File; reemplazar: boolean }) =>
      subirEvidenciaUte(idProyecto, fichero, reemplazar),
    onSuccess: (res) => {
      limpiarMensajes();
      setConfirmarReemplazoUte(false);
      setFicheroUte(null);
      if (inputUteRef.current) inputUteRef.current.value = "";
      setMensaje(`Evidencia UTE «${res.anexo.titulo}» guardada correctamente.`);
      invalidarPublicacion();
    },
    onError: (err) => {
      setMensaje(null);
      if (err instanceof ErrorApi && err.codigo === "EVIDENCIA_UTE_EXISTENTE") {
        setConfirmarReemplazoUte(true);
        setErrorAccion(err.texto ?? "Ya existe una evidencia UTE en esta edición.");
        return;
      }
      setConfirmarReemplazoUte(false);
      setErrorAccion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido subir la evidencia UTE.",
      );
    },
  });

  const mutacionSincronizarSum = useMutation({
    mutationFn: () => sincronizarSuministradoresPublicacion(idProyecto),
    onSuccess: (res) => {
      limpiarMensajes();
      setMensaje(
        `Suministradores sincronizados: ${res.insertados} añadidos y ${res.eliminados} retirados.`,
      );
      invalidarPublicacion();
    },
    onError: (err) => {
      setMensaje(null);
      setErrorAccion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se han podido sincronizar los suministradores.",
      );
    },
  });

  const mutacionSubirSum = useMutation({
    mutationFn: ({ idRegistro, fichero }: { idRegistro: number; fichero: File }) =>
      subirEvidenciaSuministrador(idProyecto, idRegistro, fichero),
    onSuccess: (res) => {
      limpiarMensajes();
      setSumSubiendoId(null);
      setFicheroSum(null);
      setMensaje(`Evidencia de suministrador «${res.anexo.titulo}» guardada correctamente.`);
      invalidarPublicacion();
    },
    onError: (err) => {
      setMensaje(null);
      setErrorAccion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido subir la evidencia del suministrador.",
      );
    },
  });

  const mutacionEliminarSum = useMutation({
    mutationFn: (idRegistro: number) => eliminarEvidenciaSuministrador(idProyecto, idRegistro),
    onSuccess: () => {
      const nombre = sumPendienteEliminar?.nombre ?? "";
      limpiarMensajes();
      setSumPendienteEliminar(null);
      setMensaje(`Evidencia del suministrador «${nombre}» eliminada correctamente.`);
      invalidarPublicacion();
    },
    onError: (err) => {
      setSumPendienteEliminar(null);
      setMensaje(null);
      setErrorAccion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido eliminar la evidencia del suministrador.",
      );
    },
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

  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se ha podido cargar el panel de publicación de la edición.";
  const estadoError = error instanceof ErrorApi ? error.estado : undefined;

  const puedeEditarEdicion = Boolean(data?.edicion.esEdicionActiva) && !modoConsulta;
  const pestanas: { id: PestanaPublicacion; etiqueta: string; contador?: number }[] = [
    { id: "estado", etiqueta: "Estado y propuesta" },
    {
      id: "publicabilidad",
      etiqueta: "Informe de publicabilidad",
      contador: data?.informePublicabilidad.totalBloqueos,
    },
    { id: "generales", etiqueta: "Datos generales" },
    ...(data?.proyecto.enUte ? [{ id: "ute" as const, etiqueta: "Evidencia UTE" }] : []),
    {
      id: "suministradores",
      etiqueta: "Suministradores",
      contador: data?.suministradores.total,
    },
    ...(esCalidad ? [{ id: "notas" as const, etiqueta: "Notas de Calidad" }] : []),
    {
      id: "historial",
      etiqueta: "Historial",
      contador: data
        ? data.historialPublicaciones.length + data.historialCorreosRevision.length
        : undefined,
    },
  ];

  const alEnviarRechazo = (e: FormEvent) => {
    e.preventDefault();
    if (!motivoRechazo.trim()) {
      setErrorAccion("Debe indicar el motivo del rechazo de la propuesta.");
      return;
    }
    mutacionRechazar.mutate(motivoRechazo.trim());
  };

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <nav className="crumb" aria-label="Ruta de navegación">
            <Link to="/gestiones">Gestiones de riesgo</Link>
            <span aria-hidden="true">›</span>
            <Link to={`/gestiones/${idProyecto}/arbol`}>
              {data?.proyecto.proyecto ?? `Proyecto ${idProyecto}`}
            </Link>
            <span aria-hidden="true">›</span>
            <span className="cur">Publicación</span>
          </nav>
          <h1>Publicación de la edición</h1>
          <p className="sub">
            {data
              ? `${data.proyecto.proyecto} — ${data.proyecto.nombreProyecto} · Edición ${data.edicion.edicion} (${
                  data.edicion.publicada ? "Publicada · Solo lectura" : "Activa"
                })`
              : "Gestión de propuesta de publicación, evidencias obligatorias, informe de publicabilidad e historial."}
          </p>
        </div>
        <div className="page-actions">
          {data && data.ediciones.length > 0 && (
            <select
              className="ed-select"
              aria-label="Seleccionar edición para publicación"
              value={data.edicion.idEdicion}
              onChange={(e) => {
                const next = new URLSearchParams(searchParams);
                next.set("edicionId", e.target.value);
                setSearchParams(next);
                setNotasModificadas(false);
                limpiarMensajes();
              }}
            >
              {data.ediciones.map((ed) => (
                <option key={ed.idEdicion} value={ed.idEdicion}>
                  Ed. {ed.edicion} ({ed.publicada ? "Publicada" : "Activa"})
                </option>
              ))}
            </select>
          )}
          <Link className="btn" to={`/gestiones/${idProyecto}/anexos`}>
            Anexos
          </Link>
          <Link className="btn" to={`/gestiones/${idProyecto}/arbol`}>
            Volver al árbol
          </Link>
        </div>
      </header>

      {isLoading ? (
        <p role="status">Cargando información de publicación…</p>
      ) : error ? (
        <div className={`note ${estadoError === 403 ? "amb" : "red"}`} role="alert">
          <b>{mensajeError}</b>{" "}
          {estadoError !== 403 && estadoError !== 404 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
      ) : !data ? null : (
        <>
          {mensaje && (
            <p className="note ok" role="status">
              {mensaje}
            </p>
          )}

          {errorAccion && (
            <div className="note red" role="alert">
              <b>{errorAccion}</b>
              {erroresBloqueo.length > 0 && (
                <ul className="pub-lista-errores">
                  {erroresBloqueo.map((errItem) => (
                    <li key={errItem}>{errItem}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="proyecto-tabs" role="tablist" aria-label="Apartados de publicación">
            {pestanas.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={pestana === t.id}
                className={`proyecto-tab${pestana === t.id ? " activa" : ""}`}
                onClick={() => setPestana(t.id)}
              >
                {t.etiqueta}
                {t.contador != null && <span className="cat-count">{t.contador}</span>}
              </button>
            ))}
          </div>

          {pestana === "estado" && (
            <section className="sec-box" role="tabpanel" aria-label="Estado y propuesta">
              <div className="det-head">
                <div>
                  <h2>
                    Edición {data.edicion.edicion} ·{" "}
                    {ETIQUETA_ESTADO_PROPUESTA[data.edicion.estadoPropuesta].texto}
                  </h2>
                  <div className="det-badges">
                    <span
                      className={`gr-badge ${ETIQUETA_ESTADO_PROPUESTA[data.edicion.estadoPropuesta].clase}`}
                    >
                      {ETIQUETA_ESTADO_PROPUESTA[data.edicion.estadoPropuesta].texto}
                    </span>
                    <span
                      className={`gr-badge ${data.informePublicabilidad.publicable ? "ok" : "err"}`}
                    >
                      {data.informePublicabilidad.publicable
                        ? "Edición publicable"
                        : `${data.informePublicabilidad.totalBloqueos} bloqueos de publicabilidad`}
                    </span>
                    {data.edicion.propuestaEsUltimaEdicion && (
                      <span className="gr-badge warn">Propuesta como última edición (cierre)</span>
                    )}
                  </div>
                </div>
                <div className="form-actions">
                  {puedeEditarEdicion && data.edicion.fechaPreparadaParaPublicar == null && (
                    <button
                      type="button"
                      className="btn pri"
                      disabled={mutacionProponer.isPending}
                      onClick={() => mutacionProponer.mutate()}
                    >
                      {mutacionProponer.isPending ? "Proponiendo…" : "Proponer publicación"}
                    </button>
                  )}
                  {puedeEditarEdicion && data.edicion.fechaPreparadaParaPublicar != null && (
                    <button
                      type="button"
                      className="btn"
                      disabled={mutacionQuitarPropuesta.isPending}
                      onClick={() => mutacionQuitarPropuesta.mutate()}
                    >
                      {mutacionQuitarPropuesta.isPending ? "Retirando…" : "Retirar propuesta"}
                    </button>
                  )}
                  {esCalidad &&
                    puedeEditarEdicion &&
                    data.edicion.fechaPreparadaParaPublicar != null && (
                      <button
                        type="button"
                        className="btn dng-outline"
                        onClick={() => {
                          limpiarMensajes();
                          setMostrarRechazo((v) => !v);
                        }}
                      >
                        Rechazar propuesta
                      </button>
                    )}
                  {esCalidad &&
                    puedeEditarEdicion &&
                    !data.edicion.publicada &&
                    data.edicion.fechaPreparadaParaPublicar != null && (
                      <button
                        type="button"
                        className="btn pri"
                        disabled={mutacionPublicar.isPending}
                        onClick={() =>
                          mutacionPublicar.mutate(data.edicion.propuestaEsUltimaEdicion)
                        }
                      >
                        {mutacionPublicar.isPending ? "Publicando…" : "Ejecutar publicación"}
                      </button>
                    )}
                </div>
              </div>

              {data.edicion.propuestaRechazadaFecha && (
                <div className="alert-box err" role="status">
                  <div>
                    <strong>
                      Propuesta rechazada por Calidad el {data.edicion.propuestaRechazadaFecha}
                      {data.edicion.usuarioCalidadRechazaPropuesta
                        ? ` (${data.edicion.usuarioCalidadRechazaPropuesta})`
                        : ""}
                      :
                    </strong>{" "}
                    {data.edicion.propuestaRechazadaMotivo ?? "Sin motivo detallado."}
                  </div>
                </div>
              )}

              {esCalidad && mostrarRechazo && puedeEditarEdicion && (
                <form className="confirm-box" onSubmit={alEnviarRechazo}>
                  <p>
                    <b>Rechazar propuesta de publicación de la edición {data.edicion.edicion}</b>
                  </p>
                  <div className="campo">
                    <label htmlFor="motivo-rechazo-publicacion">Motivo del rechazo *</label>
                    <textarea
                      id="motivo-rechazo-publicacion"
                      rows={3}
                      maxLength={4000}
                      value={motivoRechazo}
                      onChange={(e) => setMotivoRechazo(e.target.value)}
                      placeholder="Indique los motivos por los que se devuelve la propuesta al equipo técnico…"
                      required
                    />
                  </div>
                  <div className="form-actions">
                    <button type="submit" className="btn dng" disabled={mutacionRechazar.isPending}>
                      {mutacionRechazar.isPending ? "Rechazando…" : "Confirmar rechazo"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setMostrarRechazo(false);
                        setMotivoRechazo("");
                      }}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              )}

              <dl className="kv three">
                <div className="kv-item">
                  <dt>Fecha propuesta publicación</dt>
                  <dd>{data.edicion.fechaPreparadaParaPublicar ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Propuesta por</dt>
                  <dd>{data.edicion.usuarioProponePublicar ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Fecha máx. próxima publicación</dt>
                  <dd>{data.edicion.fechaMaxProximaPublicacion ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Evidencia UTE</dt>
                  <dd>
                    {!data.evidenciaUte.requerida
                      ? "No requerida"
                      : data.evidenciaUte.cumplida
                        ? "Completa"
                        : "Pendiente"}
                  </dd>
                </div>
                <div className="kv-item">
                  <dt>Evidencias de suministradores</dt>
                  <dd>
                    {data.suministradores.total === 0
                      ? "Sin suministradores"
                      : data.suministradores.pendientes === 0
                        ? `Completas (${data.suministradores.total}/${data.suministradores.total})`
                        : `${data.suministradores.pendientes} pendientes de ${data.suministradores.total}`}
                  </dd>
                </div>
                <div className="kv-item">
                  <dt>Último cambio</dt>
                  <dd>
                    {data.edicion.fechaUltimoCambio ?? "—"}
                    {data.edicion.usuarioUltimoCambio
                      ? ` (${data.edicion.usuarioUltimoCambio})`
                      : ""}
                  </dd>
                </div>
              </dl>

              {!data.informePublicabilidad.publicable && (
                <div className="alert-box warn">
                  <span>
                    Hay {data.informePublicabilidad.totalBloqueos} bloqueos pendientes de resolver
                    antes de proponer la publicación.{" "}
                    <button
                      type="button"
                      className="mini-link"
                      onClick={() => setPestana("publicabilidad")}
                    >
                      Consultar el informe de publicabilidad
                    </button>
                  </span>
                </div>
              )}
            </section>
          )}

          {pestana === "publicabilidad" && (
            <section className="sec-box" role="tabpanel" aria-label="Informe de publicabilidad">
              <div className="det-head">
                <div>
                  <h2>Informe de publicabilidad en vivo</h2>
                  <p className="sub">
                    Comprobación directa de requisitos de edición, evidencias obligatorias y riesgos
                    activos.
                  </p>
                </div>
                <div className="det-badges">
                  <span
                    className={`gr-badge ${data.informePublicabilidad.publicable ? "ok" : "err"}`}
                  >
                    {data.informePublicabilidad.publicable
                      ? "Publicable"
                      : `${data.informePublicabilidad.totalBloqueos} bloqueos`}
                  </span>
                  {data.informePublicabilidad.modoCierre && (
                    <span className="gr-badge warn">
                      Modo última edición (dispensa priorización y planes)
                    </span>
                  )}
                </div>
              </div>

              {data.edicion.publicada ? (
                <p className="note ok">
                  Esta edición ya está publicada; no presenta bloqueos de publicabilidad.
                </p>
              ) : (
                <>
                  <h3>Comprobaciones de edición</h3>
                  <div className="tabla-wrap">
                    <table className="tabla-datos">
                      <thead>
                        <tr>
                          <th scope="col">Requisito</th>
                          <th scope="col">Estado</th>
                          <th scope="col">Detalle</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.informePublicabilidad.checksEdicion.map((chk) => (
                          <tr key={chk.clave}>
                            <td>{chk.etiqueta}</td>
                            <td>
                              <span className={`gr-badge ${chk.correcto ? "ok" : "err"}`}>
                                {chk.correcto ? "Correcto" : "Bloqueo"}
                              </span>
                            </td>
                            <td>{chk.detalle ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <h3>
                    Riesgos evaluados ({data.informePublicabilidad.riesgosEvaluados.length}) ·{" "}
                    {data.informePublicabilidad.riesgosBloqueantes.length} bloqueantes
                  </h3>
                  {data.informePublicabilidad.riesgosEvaluados.length === 0 ? (
                    <p className="sub">No hay riesgos registrados en esta edición.</p>
                  ) : (
                    <div className="tabla-wrap">
                      <table className="tabla-datos">
                        <thead>
                          <tr>
                            <th scope="col">Riesgo</th>
                            <th scope="col">Estado</th>
                            <th scope="col">Prioridad</th>
                            <th scope="col">Resultado</th>
                            <th scope="col">Detalle / Bloqueos</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.informePublicabilidad.riesgosEvaluados.map((r) => (
                            <tr key={r.idRiesgo}>
                              <td>
                                <Link
                                  className="tabla-enlace"
                                  to={`/gestiones/${idProyecto}/riesgos/${r.idRiesgo}`}
                                >
                                  {r.codigo}
                                </Link>
                                <div className="sub">{r.descripcion}</div>
                              </td>
                              <td>{r.estado}</td>
                              <td>{r.priorizacion ?? "—"}</td>
                              <td>
                                <span className={`gr-badge ${r.publicable ? "ok" : "err"}`}>
                                  {r.retirado
                                    ? "Retirado / Cerrado"
                                    : r.publicable
                                      ? "Listo"
                                      : "Bloqueante"}
                                </span>
                              </td>
                              <td>
                                {r.errores.length > 0 ? (
                                  <ul className="pub-lista-errores">
                                    {r.errores.map((e) => (
                                      <li key={e}>{e}</li>
                                    ))}
                                  </ul>
                                ) : r.checks.some((c) => c.dispensadoPorCierre) ? (
                                  <span className="gr-badge warn">Dispensado por modo cierre</span>
                                ) : (
                                  <span className="sub">Sin incidencias</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {pestana === "generales" && (
            <section className="sec-box" role="tabpanel" aria-label="Datos generales">
              <h2>Datos generales de la edición {data.edicion.edicion}</h2>
              <p className="sub">
                {data.edicion.publicada
                  ? "Firmantes y datos congelados en la edición publicada."
                  : "Firmantes vigentes del proyecto aplicables a la edición activa."}
              </p>
              <dl className="kv three">
                <div className="kv-item">
                  <dt>Expediente / Proyecto</dt>
                  <dd>{data.proyecto.proyecto}</dd>
                </div>
                <div className="kv-item">
                  <dt>Nombre del proyecto</dt>
                  <dd>{data.proyecto.nombreProyecto}</dd>
                </div>
                <div className="kv-item">
                  <dt>Código documental</dt>
                  <dd>{data.proyecto.codigoDocumento ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Elaborado por</dt>
                  <dd>{data.edicion.elaborado ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Revisado por</dt>
                  <dd>{data.edicion.revisado ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Aprobado por</dt>
                  <dd>{data.edicion.aprobado ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Jurídica</dt>
                  <dd>{data.proyecto.juridica ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Cliente</dt>
                  <dd>{data.proyecto.cliente ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Responsable Calidad</dt>
                  <dd>{data.proyecto.responsableCalidad ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>En UTE</dt>
                  <dd>{data.proyecto.enUte ? "Sí" : "No"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Correo RAC</dt>
                  <dd>{data.proyecto.correoRac ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Fecha prevista cierre</dt>
                  <dd>{data.proyecto.fechaPrevistaCierre ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Fecha edición</dt>
                  <dd>{data.edicion.fechaEdicion ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Fecha publicación</dt>
                  <dd>{data.edicion.fechaPublicacion ?? "—"}</dd>
                </div>
                <div className="kv-item">
                  <dt>Archivo informe</dt>
                  <dd>{data.edicion.nombreArchivoInforme ?? "—"}</dd>
                </div>
              </dl>
            </section>
          )}

          {pestana === "ute" && data.proyecto.enUte && (
            <section className="sec-box" role="tabpanel" aria-label="Evidencia UTE">
              <h2>Evidencia de acuerdo UTE (Edición {data.edicion.edicion})</h2>
              <p className="sub">
                El título se genera automáticamente como «ED {data.edicion.edicion} Acuerdo
                tratamiento Riesgos con miembros de UTE».
              </p>

              {data.evidenciaUte.anexo ? (
                <div className="alert-box ok">
                  <div>
                    <strong>Evidencia actual:</strong> {data.evidenciaUte.anexo.titulo} (
                    {data.evidenciaUte.anexo.nombreArchivo ?? "sin archivo"} ·{" "}
                    {data.evidenciaUte.anexo.fechaAnexo ?? "—"}){" "}
                    {data.evidenciaUte.anexo.nombreArchivo && (
                      <a
                        className="tabla-enlace"
                        href={urlDescargarAnexo(idProyecto, data.evidenciaUte.anexo.idAnexo)}
                        download={data.evidenciaUte.anexo.nombreArchivo}
                      >
                        Descargar
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <p className="note amb" role="status">
                  Falta adjuntar la evidencia del acuerdo UTE en esta edición.
                </p>
              )}

              {puedeEditarEdicion && (
                <form
                  className="form-grid two"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!ficheroUte) {
                      setErrorAccion("Debe seleccionar el fichero del acuerdo UTE.");
                      return;
                    }
                    mutacionSubirUte.mutate({
                      fichero: ficheroUte,
                      reemplazar: confirmarReemplazoUte,
                    });
                  }}
                >
                  <div className="campo full">
                    <label htmlFor="fichero-evidencia-ute">Fichero de evidencia UTE *</label>
                    <input
                      ref={inputUteRef}
                      id="fichero-evidencia-ute"
                      type="file"
                      accept={EXTENSIONES_ANEXO.map((ext) => `.${ext}`).join(",")}
                      disabled={!data.almacenDisponible}
                      onChange={(e) => {
                        setFicheroUte(e.target.files?.[0] ?? null);
                        setConfirmarReemplazoUte(false);
                      }}
                    />
                  </div>
                  <div className="campo full form-actions">
                    <button
                      type="submit"
                      className="btn pri"
                      disabled={
                        !data.almacenDisponible || !ficheroUte || mutacionSubirUte.isPending
                      }
                    >
                      {mutacionSubirUte.isPending
                        ? "Guardando…"
                        : confirmarReemplazoUte
                          ? "Confirmar reemplazo de evidencia UTE"
                          : "Subir evidencia UTE"}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

          {pestana === "suministradores" && (
            <section className="sec-box" role="tabpanel" aria-label="Suministradores">
              <div className="det-head">
                <div>
                  <h2>Evidencias de suministradores (Edición {data.edicion.edicion})</h2>
                  <p className="sub">
                    Subcontratistas directos de miembros del consorcio propio en el expediente.
                  </p>
                </div>
                {puedeEditarEdicion && (
                  <button
                    type="button"
                    className="btn"
                    disabled={mutacionSincronizarSum.isPending}
                    onClick={() => mutacionSincronizarSum.mutate()}
                  >
                    {mutacionSincronizarSum.isPending
                      ? "Sincronizando…"
                      : "Sincronizar suministradores"}
                  </button>
                )}
              </div>

              {sumPendienteEliminar && (
                <div
                  className="confirm-box"
                  role="alertdialog"
                  aria-label="Confirmar eliminación de evidencia de suministrador"
                >
                  <p>
                    <b>
                      ¿Desea eliminar la evidencia del suministrador «{sumPendienteEliminar.nombre}
                      »?
                    </b>{" "}
                    Se desvinculará de esta edición y se borrará el anexo del almacenamiento.
                  </p>
                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn dng"
                      disabled={mutacionEliminarSum.isPending}
                      onClick={() => mutacionEliminarSum.mutate(sumPendienteEliminar.id)}
                    >
                      {mutacionEliminarSum.isPending ? "Eliminando…" : "Confirmar eliminación"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setSumPendienteEliminar(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {data.suministradores.elementos.length === 0 ? (
                <p className="sub">
                  No constan suministradores asignados a esta edición. Pulse «Sincronizar
                  suministradores» para cargarlos desde el expediente si procede.
                </p>
              ) : (
                <div className="tabla-wrap">
                  <table className="tabla-datos">
                    <thead>
                      <tr>
                        <th scope="col">Suministrador</th>
                        <th scope="col">CIF</th>
                        <th scope="col">Estado</th>
                        <th scope="col">Evidencia</th>
                        <th scope="col">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.suministradores.elementos.map((s) => (
                        <tr key={s.id}>
                          <td>{s.nombre}</td>
                          <td>{s.cif ?? "—"}</td>
                          <td>
                            <span className={`gr-badge ${s.idAnexo != null ? "ok" : "err"}`}>
                              {s.idAnexo != null ? "Evidencia adjunta" : "Pendiente"}
                            </span>
                          </td>
                          <td>
                            {s.idAnexo != null ? (
                              <>
                                <div>{s.anexoTitulo ?? `Anexo #${s.idAnexo}`}</div>
                                {s.anexoArchivo && (
                                  <a
                                    className="tabla-enlace"
                                    href={urlDescargarAnexo(idProyecto, s.idAnexo)}
                                    download={s.anexoArchivo}
                                  >
                                    {s.anexoArchivo}
                                  </a>
                                )}
                              </>
                            ) : (
                              <span className="sub">—</span>
                            )}
                          </td>
                          <td>
                            {puedeEditarEdicion ? (
                              sumSubiendoId === s.id ? (
                                <form
                                  className="inline-rename-form"
                                  onSubmit={(ev) => {
                                    ev.preventDefault();
                                    if (!ficheroSum) {
                                      setErrorAccion(
                                        "Seleccione un fichero para el suministrador.",
                                      );
                                      return;
                                    }
                                    mutacionSubirSum.mutate({
                                      idRegistro: s.id,
                                      fichero: ficheroSum,
                                    });
                                  }}
                                >
                                  <input
                                    type="file"
                                    aria-label={`Fichero de evidencia para ${s.nombre}`}
                                    accept={EXTENSIONES_ANEXO.map((ext) => `.${ext}`).join(",")}
                                    onChange={(ev) => setFicheroSum(ev.target.files?.[0] ?? null)}
                                    required
                                  />
                                  <button
                                    type="submit"
                                    className="btn pri tarea-accion"
                                    disabled={mutacionSubirSum.isPending}
                                  >
                                    Guardar
                                  </button>
                                  <button
                                    type="button"
                                    className="btn tarea-accion"
                                    onClick={() => {
                                      setSumSubiendoId(null);
                                      setFicheroSum(null);
                                    }}
                                  >
                                    Cancelar
                                  </button>
                                </form>
                              ) : (
                                <div className="acciones-celda">
                                  <button
                                    type="button"
                                    className="btn tarea-accion"
                                    disabled={!data.almacenDisponible}
                                    onClick={() => {
                                      limpiarMensajes();
                                      setSumSubiendoId(s.id);
                                      setFicheroSum(null);
                                    }}
                                  >
                                    {s.idAnexo != null ? "Reemplazar evidencia" : "Subir evidencia"}
                                  </button>
                                  {s.idAnexo != null && (
                                    <button
                                      type="button"
                                      className="btn dng-outline tarea-accion"
                                      onClick={() => {
                                        limpiarMensajes();
                                        setSumPendienteEliminar(s);
                                      }}
                                    >
                                      Quitar evidencia
                                    </button>
                                  )}
                                </div>
                              )
                            ) : (
                              <span className="sub">Solo lectura</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {pestana === "notas" && esCalidad && (
            <section className="sec-box" role="tabpanel" aria-label="Notas de Calidad">
              <h2>Notas de Calidad para publicación</h2>
              <p className="sub">
                Observaciones internas de Calidad asociadas a la edición {data.edicion.edicion}.
              </p>
              <form
                className="form-grid"
                onSubmit={(e) => {
                  e.preventDefault();
                  mutacionNotas.mutate(notasCalidad);
                }}
              >
                <div className="campo full">
                  <label htmlFor="notas-calidad-publicacion">Notas de Calidad</label>
                  <textarea
                    id="notas-calidad-publicacion"
                    rows={5}
                    maxLength={8000}
                    disabled={!puedeEditarEdicion}
                    value={notasCalidad}
                    onChange={(e) => {
                      setNotasCalidad(e.target.value);
                      setNotasModificadas(true);
                    }}
                    placeholder="Añada observaciones o verificaciones previas a la publicación…"
                  />
                </div>
                {puedeEditarEdicion && (
                  <div className="campo full form-actions">
                    <button type="submit" className="btn pri" disabled={mutacionNotas.isPending}>
                      {mutacionNotas.isPending ? "Guardando…" : "Guardar notas de Calidad"}
                    </button>
                  </div>
                )}
              </form>
            </section>
          )}

          {pestana === "historial" && (
            <section className="sec-box" role="tabpanel" aria-label="Historial de publicación">
              <h2>Historial de publicación (Edición {data.edicion.edicion})</h2>
              {data.historialPublicaciones.length === 0 ? (
                <p className="sub">
                  No constan eventos de publicación registrados en esta edición.
                </p>
              ) : (
                <div className="tabla-wrap">
                  <table className="tabla-datos">
                    <thead>
                      <tr>
                        <th scope="col">Fecha registro</th>
                        <th scope="col">Evento</th>
                        <th scope="col">Fecha evento</th>
                        <th scope="col">Usuario</th>
                        <th scope="col">Motivo / Detalle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.historialPublicaciones.map((ev) => {
                        const fechaEvento =
                          ev.fechaPublicacion ??
                          ev.fechaRechazoCalidad ??
                          ev.fechaQuitarPropuesta ??
                          ev.fechaPreparadaParaPublicar ??
                          "—";
                        const usuario =
                          ev.usuarioPublicacion ??
                          ev.usuarioQuitarPropuesta ??
                          ev.usuarioPreparadaParaPublicar ??
                          "—";
                        return (
                          <tr key={ev.id}>
                            <td>{ev.fechaRegistro ?? "—"}</td>
                            <td>
                              <span
                                className={`gr-badge ${
                                  ev.tipoEvento === "rechazo"
                                    ? "err"
                                    : ev.tipoEvento === "publicacion"
                                      ? "ok"
                                      : ev.tipoEvento === "propuesta"
                                        ? "info"
                                        : "neu"
                                }`}
                              >
                                {ETIQUETA_EVENTO_LOG[ev.tipoEvento]}
                              </span>
                            </td>
                            <td>{fechaEvento}</td>
                            <td>{usuario}</td>
                            <td>{ev.motivoRechazoCalidad ?? "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <h3>Registro de avisos de revisión</h3>
              {data.historialCorreosRevision.length === 0 ? (
                <p className="sub">No constan envíos de correo de revisión registrados.</p>
              ) : (
                <div className="tabla-wrap">
                  <table className="tabla-datos">
                    <thead>
                      <tr>
                        <th scope="col">Fecha envío</th>
                        <th scope="col">Usuario Calidad</th>
                        <th scope="col">Referencia correo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.historialCorreosRevision.map((c) => (
                        <tr key={c.id}>
                          <td>{c.fechaCorreoRevision ?? "—"}</td>
                          <td>{c.usuarioCalidad ?? "—"}</td>
                          <td>{c.idCorreo != null && c.idCorreo > 0 ? `#${c.idCorreo}` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
