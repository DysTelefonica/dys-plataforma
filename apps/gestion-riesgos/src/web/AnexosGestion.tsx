import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { EXTENSIONES_ANEXO } from "../shared/anexos-publicacion";
import {
  type AmbitoAnexo,
  type AmbitoAnexoItem,
  type AnexoItem,
  ambitoAnexoSchema,
} from "../shared/biblioteca";
import type { Me } from "../shared/me";
import {
  ErrorApi,
  eliminarAnexoGestion,
  fetchAnexosGestion,
  renombrarAnexoGestion,
  subirAnexoGestion,
  urlDescargarAnexo,
} from "./api";

const AMBITOS: readonly { valor: AmbitoAnexo; etiqueta: string }[] = [
  { valor: "todos", etiqueta: "Todos los ámbitos" },
  { valor: "proyecto", etiqueta: "Proyecto" },
  { valor: "edicion", etiqueta: "Edición" },
  { valor: "riesgo", etiqueta: "Riesgo" },
  { valor: "accion", etiqueta: "Acción" },
];

const ETIQUETA_AMBITO: Record<AmbitoAnexoItem, string> = {
  proyecto: "Proyecto",
  edicion: "Edición",
  riesgo: "Riesgo",
  accion: "Acción",
};

type AmbitoSubida = "edicion" | "riesgo" | "accion";

function leerEnteroPositivo(valor: string | null): number | undefined {
  if (!valor) return undefined;
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function AnexosGestion({ me }: { me: Me }) {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const idProyecto = Number(id);
  const valido = Number.isInteger(idProyecto) && idProyecto > 0;

  const edicionId = leerEnteroPositivo(params.get("edicionId"));
  const riesgoId = leerEnteroPositivo(params.get("riesgoId"));
  const ambitoRaw = params.get("ambito");
  const desdePlan = ambitoRaw === "plan";
  const ambitoParsed = ambitoAnexoSchema.safeParse(ambitoRaw ?? "todos");
  const ambito: AmbitoAnexo = ambitoParsed.success ? ambitoParsed.data : "todos";

  // Upload form state
  const [mostrarSubida, setMostrarSubida] = useState(false);
  const [ambitoSubida, setAmbitoSubida] = useState<AmbitoSubida>(
    riesgoId != null ? "riesgo" : "edicion",
  );
  const [idRiesgoSubida, setIdRiesgoSubida] = useState<string>(riesgoId ? String(riesgoId) : "");
  const [accionSubida, setAccionSubida] = useState<string>("");
  const [tituloSubida, setTituloSubida] = useState("");
  const [ficheroSubida, setFicheroSubida] = useState<File | null>(null);
  const inputFicheroRef = useRef<HTMLInputElement | null>(null);

  // Inline rename & delete confirmation state
  const [editandoAnexoId, setEditandoAnexoId] = useState<number | null>(null);
  const [tituloEditado, setTituloEditado] = useState("");
  const [pendienteEliminar, setPendienteEliminar] = useState<AnexoItem | null>(null);

  // Feedback banners
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["anexos-gestion", idProyecto, edicionId ?? null, riesgoId ?? null, ambito],
    queryFn: ({ signal }) =>
      fetchAnexosGestion(idProyecto, { edicionId, riesgoId, ambito }, signal),
    enabled: valido,
  });

  const invalidarAnexos = () => {
    void queryClient.invalidateQueries({ queryKey: ["anexos-gestion", idProyecto] });
    void queryClient.invalidateQueries({ queryKey: ["arbol-riesgos", idProyecto] });
    void queryClient.invalidateQueries({ queryKey: ["publicacion-gestion", idProyecto] });
  };

  const mutacionSubir = useMutation({
    mutationFn: async () => {
      if (!ficheroSubida) {
        throw new ErrorApi(400, undefined, "Debe seleccionar un fichero para subir el anexo.");
      }
      const form = new FormData();
      form.set("ambito", ambitoSubida);
      form.set("titulo", tituloSubida.trim());
      form.set("fichero", ficheroSubida);
      if (ambitoSubida === "riesgo" || ambitoSubida === "accion") {
        form.set("idRiesgo", idRiesgoSubida);
      }
      if (ambitoSubida === "accion" && accionSubida) {
        const [tipo, idStr] = accionSubida.split(":");
        if (tipo === "PM" && idStr) form.set("idAccionMitigacion", idStr);
        if (tipo === "PC" && idStr) form.set("idAccionContingencia", idStr);
      }
      return subirAnexoGestion(idProyecto, form);
    },
    onSuccess: (res) => {
      setErrorAccion(null);
      setMensaje(`Anexo «${res.anexo.titulo}» subido correctamente.`);
      setTituloSubida("");
      setFicheroSubida(null);
      if (inputFicheroRef.current) inputFicheroRef.current.value = "";
      setMostrarSubida(false);
      invalidarAnexos();
    },
    onError: (err) => {
      setMensaje(null);
      setErrorAccion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido subir el anexo seleccionado.",
      );
    },
  });

  const mutacionRenombrar = useMutation({
    mutationFn: ({ idAnexo, titulo }: { idAnexo: number; titulo: string }) =>
      renombrarAnexoGestion(idProyecto, idAnexo, { titulo }),
    onSuccess: (res) => {
      setEditandoAnexoId(null);
      setTituloEditado("");
      setErrorAccion(null);
      setMensaje(`Título actualizado a «${res.anexo.titulo}».`);
      invalidarAnexos();
    },
    onError: (err) => {
      setMensaje(null);
      setErrorAccion(
        err instanceof ErrorApi && err.texto ? err.texto : "No se ha podido renombrar el anexo.",
      );
    },
  });

  const mutacionEliminar = useMutation({
    mutationFn: (idAnexo: number) => eliminarAnexoGestion(idProyecto, idAnexo),
    onSuccess: () => {
      const titulo = pendienteEliminar?.titulo ?? "";
      setPendienteEliminar(null);
      setErrorAccion(null);
      setMensaje(`Anexo «${titulo}» eliminado correctamente.`);
      invalidarAnexos();
    },
    onError: (err) => {
      setPendienteEliminar(null);
      setMensaje(null);
      setErrorAccion(
        err instanceof ErrorApi && err.texto ? err.texto : "No se ha podido eliminar el anexo.",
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

  const cambiarAmbito = (nuevo: AmbitoAnexo) => {
    const next = new URLSearchParams(params);
    if (nuevo === "todos") next.delete("ambito");
    else next.set("ambito", nuevo);
    setParams(next);
  };

  const limpiarFiltroNodo = () => {
    const next = new URLSearchParams(params);
    next.delete("edicionId");
    next.delete("riesgoId");
    if (next.get("ambito") === "plan") next.delete("ambito");
    setParams(next);
  };

  const puedeEditar =
    !me.suplantacion &&
    data?.puedeEditar === true &&
    data.edicionActiva != null &&
    !data.edicionActiva.publicada &&
    data.proyectoCerrado !== true;

  const edicionActivaId = data?.edicionActiva?.idEdicion ?? null;
  const riesgosActivos = data?.riesgosEdicionActiva ?? [];
  const riesgoElegido = riesgosActivos.find((r) => String(r.idRiesgo) === idRiesgoSubida) ?? null;

  const alEnviarSubida = (e: FormEvent) => {
    e.preventDefault();
    setMensaje(null);
    setErrorAccion(null);
    if (!tituloSubida.trim()) {
      setErrorAccion("El título del anexo es obligatorio.");
      return;
    }
    if (!ficheroSubida) {
      setErrorAccion("Debe seleccionar un fichero para subir el anexo.");
      return;
    }
    if ((ambitoSubida === "riesgo" || ambitoSubida === "accion") && !idRiesgoSubida) {
      setErrorAccion("Debe seleccionar un riesgo de la edición activa.");
      return;
    }
    if (ambitoSubida === "accion" && !accionSubida) {
      setErrorAccion("Debe seleccionar una acción del riesgo elegido.");
      return;
    }
    mutacionSubir.mutate();
  };

  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se han podido cargar los anexos de la gestión de riesgo.";
  const estadoError = error instanceof ErrorApi ? error.estado : undefined;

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
            <span className="cur">Anexos</span>
          </nav>
          <h1>Anexos de la gestión de riesgo</h1>
          <p className="sub">
            {data
              ? `${data.proyecto.proyecto} — ${data.proyecto.nombreProyecto}${
                  puedeEditar && data.edicionActiva
                    ? ` · Edición ${data.edicionActiva.edicion} activa (editable).`
                    : " · Consulta en solo lectura."
                }`
              : "Relación de anexos y evidencias asociadas al proyecto, sus ediciones, riesgos y acciones."}
          </p>
        </div>
        <div className="page-actions">
          {puedeEditar && !desdePlan && (
            <button
              type="button"
              className="btn pri"
              disabled={data?.almacenDisponible === false}
              onClick={() => {
                setMensaje(null);
                setErrorAccion(null);
                setMostrarSubida((v) => !v);
              }}
            >
              {mostrarSubida ? "Ocultar alta de anexo" : "Subir anexo"}
            </button>
          )}
          <Link className="btn" to={`/gestiones/${idProyecto}/publicacion`}>
            Publicación
          </Link>
          <Link className="btn" to={`/gestiones/${idProyecto}/arbol`}>
            Volver al árbol
          </Link>
          <Link className="btn" to={`/gestiones/${idProyecto}/cambios`}>
            Control de cambios
          </Link>
        </div>
      </header>

      {desdePlan && (
        <p className="note amb" role="status">
          <b>Alta de anexos no disponible a nivel de plan.</b> No se permite adjuntar anexos
          directamente a un plan; limpie el filtro de nodo o seleccione la edición, un riesgo o una
          acción para adjuntar documentación.
        </p>
      )}

      {puedeEditar && data?.almacenDisponible === false && (
        <p className="note amb" role="status">
          El almacenamiento de ficheros no está configurado en esta instalación: la subida y la
          descarga de anexos están temporalmente deshabilitadas.
        </p>
      )}

      {mensaje && (
        <p className="note ok" role="status">
          {mensaje}
        </p>
      )}

      {errorAccion && (
        <p className="note red" role="alert">
          <b>{errorAccion}</b>
        </p>
      )}

      {puedeEditar && mostrarSubida && !desdePlan && (
        <section className="sec-box" aria-label="Subir nuevo anexo">
          <h2>Nuevo anexo en la edición {data?.edicionActiva?.edicion}</h2>
          <form className="form-grid" onSubmit={alEnviarSubida}>
            <div className="campo">
              <label htmlFor="alta-anexo-ambito">Ámbito del nuevo anexo</label>
              <select
                id="alta-anexo-ambito"
                value={ambitoSubida}
                onChange={(e) => {
                  const nuevo = e.target.value as AmbitoSubida;
                  setAmbitoSubida(nuevo);
                  if (nuevo === "edicion") {
                    setIdRiesgoSubida("");
                    setAccionSubida("");
                  }
                }}
              >
                <option value="edicion">Edición activa</option>
                <option value="riesgo" disabled={riesgosActivos.length === 0}>
                  Riesgo de la edición
                </option>
                <option
                  value="accion"
                  disabled={!riesgosActivos.some((r) => r.acciones.length > 0)}
                >
                  Acción de un plan (PM/PC)
                </option>
              </select>
            </div>

            {(ambitoSubida === "riesgo" || ambitoSubida === "accion") && (
              <div className="campo">
                <label htmlFor="alta-anexo-riesgo">Riesgo *</label>
                <select
                  id="alta-anexo-riesgo"
                  value={idRiesgoSubida}
                  onChange={(e) => {
                    setIdRiesgoSubida(e.target.value);
                    setAccionSubida("");
                  }}
                  required
                >
                  <option value="">Seleccione un riesgo…</option>
                  {riesgosActivos.map((r) => (
                    <option key={r.idRiesgo} value={String(r.idRiesgo)}>
                      {r.codigo} — {r.descripcion.slice(0, 70)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {ambitoSubida === "accion" && (
              <div className="campo">
                <label htmlFor="alta-anexo-accion">Acción *</label>
                <select
                  id="alta-anexo-accion"
                  value={accionSubida}
                  onChange={(e) => setAccionSubida(e.target.value)}
                  disabled={!riesgoElegido || riesgoElegido.acciones.length === 0}
                  required
                >
                  <option value="">Seleccione una acción…</option>
                  {(riesgoElegido?.acciones ?? []).map((a) => (
                    <option key={`${a.tipo}:${a.idAccion}`} value={`${a.tipo}:${a.idAccion}`}>
                      [{a.tipo}] {a.codigo} — {a.descripcion.slice(0, 60)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="campo span-2">
              <label htmlFor="alta-anexo-titulo">Título del anexo *</label>
              <input
                id="alta-anexo-titulo"
                type="text"
                maxLength={255}
                value={tituloSubida}
                onChange={(e) => setTituloSubida(e.target.value)}
                placeholder="Ej. Acta de revisión técnica del suministro"
                required
              />
            </div>

            <div className="campo">
              <label htmlFor="alta-anexo-fichero">Fichero *</label>
              <input
                ref={inputFicheroRef}
                id="alta-anexo-fichero"
                type="file"
                accept={EXTENSIONES_ANEXO.map((ext) => `.${ext}`).join(",")}
                onChange={(e) => setFicheroSubida(e.target.files?.[0] ?? null)}
                required
              />
              <span className="campo-ayuda">
                El nombre en el almacén se asignará automáticamente según el ámbito.
              </span>
            </div>

            <div className="campo full form-actions">
              <button type="submit" className="btn pri" disabled={mutacionSubir.isPending}>
                {mutacionSubir.isPending ? "Subiendo…" : "Guardar anexo"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setMostrarSubida(false);
                  setErrorAccion(null);
                }}
              >
                Cancelar
              </button>
            </div>
          </form>
        </section>
      )}

      {pendienteEliminar && (
        <div className="confirm-box" role="alertdialog" aria-label="Confirmar eliminación de anexo">
          <p>
            <b>¿Desea eliminar el anexo «{pendienteEliminar.titulo}»?</b> Se eliminará el registro y
            el fichero asociado en el almacenamiento. Esta acción no se puede deshacer.
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn dng"
              disabled={mutacionEliminar.isPending}
              onClick={() => mutacionEliminar.mutate(pendienteEliminar.idAnexo)}
            >
              {mutacionEliminar.isPending ? "Eliminando…" : "Confirmar eliminación"}
            </button>
            <button type="button" className="btn" onClick={() => setPendienteEliminar(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      <section className="filtros-bar" aria-label="Filtrar anexos">
        <div className="campo">
          <label htmlFor="filtro-ambito">Ámbito</label>
          <select
            id="filtro-ambito"
            value={ambito}
            onChange={(e) => cambiarAmbito(e.target.value as AmbitoAnexo)}
          >
            {AMBITOS.map((op) => (
              <option key={op.valor} value={op.valor}>
                {op.etiqueta}
              </option>
            ))}
          </select>
        </div>
        {(edicionId != null || riesgoId != null || desdePlan) && (
          <div className="filtros-botones">
            <span className="gr-badge info">
              Filtrado por nodo
              {edicionId != null ? ` · Ed. ID ${edicionId}` : ""}
              {riesgoId != null ? ` · Riesgo ID ${riesgoId}` : ""}
              {desdePlan ? " · Plan (sin alta directa)" : ""}
            </span>
            <button type="button" className="btn" onClick={limpiarFiltroNodo}>
              Ver todos los anexos del proyecto
            </button>
          </div>
        )}
      </section>

      {isLoading ? (
        <p role="status">Cargando anexos…</p>
      ) : error ? (
        <div className={`note ${estadoError === 403 ? "amb" : "red"}`} role="alert">
          <b>{mensajeError}</b>{" "}
          {estadoError !== 403 && estadoError !== 404 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
      ) : !data || data.anexos.length === 0 ? (
        <div className="empty-box" role="status">
          <p>
            <b>No constan anexos para los criterios seleccionados.</b>
          </p>
          <p className="sub">
            Pruebe a seleccionar «Todos los ámbitos» o quitar el filtro de nodo si está activo.
          </p>
        </div>
      ) : (
        <section className="tabla-bloque" aria-label="Listado de anexos">
          <p className="sub" role="status">
            {data.total === 1 ? "1 anexo encontrado." : `${data.total} anexos encontrados.`}
          </p>
          <div className="tabla-wrap">
            <table className="tabla-datos">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Título</th>
                  <th scope="col">Archivo</th>
                  <th scope="col">Ámbito</th>
                  <th scope="col">Referencia</th>
                  <th scope="col">Evidencias</th>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {data.anexos.map((a) => {
                  const editableEnFila =
                    puedeEditar && (a.idEdicion == null || a.idEdicion === edicionActivaId);
                  const estaEditando = editandoAnexoId === a.idAnexo;
                  return (
                    <tr key={a.idAnexo}>
                      <td>{a.fechaAnexo ?? "—"}</td>
                      <td>
                        {estaEditando ? (
                          <form
                            className="inline-rename-form"
                            onSubmit={(ev) => {
                              ev.preventDefault();
                              if (!tituloEditado.trim()) {
                                setErrorAccion("El título del anexo es obligatorio.");
                                return;
                              }
                              mutacionRenombrar.mutate({
                                idAnexo: a.idAnexo,
                                titulo: tituloEditado.trim(),
                              });
                            }}
                          >
                            <input
                              type="text"
                              aria-label="Nuevo título del anexo"
                              maxLength={255}
                              value={tituloEditado}
                              onChange={(ev) => setTituloEditado(ev.target.value)}
                              required
                            />
                            <button
                              type="submit"
                              className="btn pri tarea-accion"
                              disabled={mutacionRenombrar.isPending}
                            >
                              Guardar
                            </button>
                            <button
                              type="button"
                              className="btn tarea-accion"
                              onClick={() => {
                                setEditandoAnexoId(null);
                                setTituloEditado("");
                              }}
                            >
                              Cancelar
                            </button>
                          </form>
                        ) : (
                          a.titulo
                        )}
                      </td>
                      <td>{a.nombreArchivo ?? "—"}</td>
                      <td>
                        <span className="gr-badge neu">{ETIQUETA_AMBITO[a.ambito]}</span>
                      </td>
                      <td>
                        {a.edicion != null ? `Ed. ${a.edicion}` : "Proyecto"}
                        {a.codigoRiesgo && (
                          <>
                            {" · "}
                            {a.idRiesgo != null ? (
                              <Link
                                className="tabla-enlace"
                                to={`/gestiones/${idProyecto}/riesgos/${a.idRiesgo}`}
                              >
                                {a.codigoRiesgo}
                              </Link>
                            ) : (
                              a.codigoRiesgo
                            )}
                          </>
                        )}
                        {a.idAccionMitigacion != null && ` · Acción PM #${a.idAccionMitigacion}`}
                        {a.idAccionContingencia != null &&
                          ` · Acción PC #${a.idAccionContingencia}`}
                      </td>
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
                      <td>
                        <div className="acciones-celda">
                          {a.nombreArchivo && (
                            <a
                              className="btn tarea-accion"
                              href={urlDescargarAnexo(idProyecto, a.idAnexo)}
                              download={a.nombreArchivo}
                            >
                              Descargar
                            </a>
                          )}
                          {editableEnFila && !estaEditando && (
                            <button
                              type="button"
                              className="btn tarea-accion"
                              onClick={() => {
                                setMensaje(null);
                                setErrorAccion(null);
                                setEditandoAnexoId(a.idAnexo);
                                setTituloEditado(a.titulo);
                              }}
                            >
                              Renombrar
                            </button>
                          )}
                          {editableEnFila && (
                            <button
                              type="button"
                              className="btn dng-outline tarea-accion"
                              onClick={() => {
                                setMensaje(null);
                                setErrorAccion(null);
                                setPendienteEliminar(a);
                              }}
                            >
                              Eliminar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
