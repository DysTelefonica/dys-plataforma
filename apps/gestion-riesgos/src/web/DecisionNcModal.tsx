import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type {
  GuardarDecisionNcBody,
  MaterializacionDecisionItem,
} from "../shared/materializaciones";
import { ErrorApi, fetchDecisionNcContexto, guardarDecisionNc } from "./api";
import { invalidarCachesRiesgo } from "./FormularioRiesgo";

export type DecisionNcModalProps = {
  idProyecto: number;
  idRiesgo: number;
  idMatInicial?: number | null;
  onCerrar: () => void;
  onGuardado?: (mensaje: string) => void;
};

function badgeDecision(item: MaterializacionDecisionItem): { clase: string; texto: string } {
  if (item.estadoDecision === "vinculada") {
    const sufijo = item.codigoNc
      ? `${item.codigoNc} (#${item.idNc})`
      : item.idNc != null
        ? `NC #${item.idNc}`
        : "NC";
    return { clase: "info", texto: `Vinculada a ${sufijo}` };
  }
  if (item.estadoDecision === "no-nc") {
    return { clase: "ok", texto: "No requiere NC" };
  }
  return { clase: "warn", texto: "Pendiente" };
}

export function DecisionNcModal({
  idProyecto,
  idRiesgo,
  idMatInicial,
  onCerrar,
  onGuardado,
}: DecisionNcModalProps) {
  const queryClient = useQueryClient();
  const [idSeleccionado, setIdSeleccionado] = useState<number | null>(idMatInicial ?? null);
  const [idNcSeleccionada, setIdNcSeleccionada] = useState<string>("");
  const [mensajeLocal, setMensajeLocal] = useState<string | null>(null);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["materializacion-decision", idProyecto, idRiesgo, idMatInicial ?? null],
    queryFn: ({ signal }) => fetchDecisionNcContexto(idProyecto, idRiesgo, idMatInicial, signal),
  });

  const materializacionesSi = (data?.materializaciones ?? []).filter((m) => m.esMaterializacion);
  const filaActiva =
    materializacionesSi.find((m) => m.id === idSeleccionado) ??
    materializacionesSi.find((m) => m.id === data?.idInicial) ??
    materializacionesSi[0] ??
    null;

  useEffect(() => {
    if (!data) return;
    setIdSeleccionado((actual) => {
      if (actual != null && materializacionesSi.some((m) => m.id === actual)) return actual;
      return data.idInicial ?? materializacionesSi[0]?.id ?? null;
    });
  }, [data, materializacionesSi]);

  useEffect(() => {
    if (!filaActiva) return;
    if (filaActiva.idNc != null) {
      setIdNcSeleccionada(String(filaActiva.idNc));
    } else if (data?.ncsDisponibles[0]) {
      setIdNcSeleccionada(String(data.ncsDisponibles[0].idNoConformidad));
    } else {
      setIdNcSeleccionada("");
    }
  }, [filaActiva, data?.ncsDisponibles]);

  const mutacion = useMutation({
    mutationFn: ({ idMat, cuerpo }: { idMat: number; cuerpo: GuardarDecisionNcBody }) =>
      guardarDecisionNc(idProyecto, idRiesgo, idMat, cuerpo),
    onSuccess: (res, vars) => {
      const codigoRiesgo = data?.riesgo.codigo ?? "riesgo";
      let mensaje: string;
      if (vars.cuerpo.accion === "no-nc") {
        mensaje = `Decisión registrada para ${codigoRiesgo}: la materialización #${res.idMaterializacion} no requiere no conformidad.`;
      } else if (vars.cuerpo.accion === "vincular-nc") {
        const refNc = res.codigoNc ? `${res.codigoNc} (#${res.idNc})` : `NC #${res.idNc}`;
        mensaje = `Materialización #${res.idMaterializacion} de ${codigoRiesgo} vinculada a ${refNc}.`;
      } else {
        mensaje = `Decisión revocada para la materialización #${res.idMaterializacion} de ${codigoRiesgo}; vuelve a quedar pendiente.`;
      }
      setErrorLocal(null);
      setMensajeLocal(mensaje);
      invalidarCachesRiesgo(queryClient, idProyecto, idRiesgo);
      void queryClient.invalidateQueries({
        queryKey: ["materializacion-decision", idProyecto, idRiesgo],
      });
      void queryClient.invalidateQueries({ queryKey: ["tareas"] });
      void queryClient.invalidateQueries({ queryKey: ["tareas-resumen"] });
      onGuardado?.(mensaje);
    },
    onError: (err) => {
      setMensajeLocal(null);
      setErrorLocal(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido guardar la decisión de no conformidad.",
      );
    },
  });

  const ejecutarDecision = (cuerpo: GuardarDecisionNcBody) => {
    if (!filaActiva) return;
    setErrorLocal(null);
    setMensajeLocal(null);
    mutacion.mutate({ idMat: filaActiva.id, cuerpo });
  };

  const vincularNcExistente = () => {
    const idNc = Number(idNcSeleccionada);
    if (!Number.isInteger(idNc) || idNc <= 0) {
      setErrorLocal("Debe seleccionar una no conformidad existente para vincular.");
      return;
    }
    ejecutarDecision({ accion: "vincular-nc", idNc });
  };

  const ncsDelProyecto = (data?.ncsDisponibles ?? []).filter((n) => n.delMismoProyecto);
  const otrasNcs = (data?.ncsDisponibles ?? []).filter((n) => !n.delMismoProyecto);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-decision-nc-titulo"
    >
      <div className="modal-panel modal-panel-wide">
        <header className="modal-head">
          <div>
            <h2 id="modal-decision-nc-titulo">Decisión de no conformidad</h2>
            {data && (
              <p className="sub">
                {data.proyecto.proyecto} — {data.proyecto.nombreProyecto} · {data.riesgo.codigo}
                {data.riesgo.descripcion ? ` · ${data.riesgo.descripcion}` : ""}
              </p>
            )}
          </div>
          <button type="button" className="btn" disabled={mutacion.isPending} onClick={onCerrar}>
            Cerrar
          </button>
        </header>

        {isLoading ? (
          <p role="status">Cargando materializaciones y no conformidades disponibles…</p>
        ) : error || !data ? (
          <div className="note red" role="alert">
            <b>
              {error instanceof ErrorApi && error.texto
                ? error.texto
                : "No se han podido cargar los datos para decidir la no conformidad."}
            </b>{" "}
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          </div>
        ) : materializacionesSi.length === 0 ? (
          <p className="note amb" role="status">
            Este riesgo no dispone de registros persistidos de materialización sobre los que emitir
            una decisión de no conformidad.
          </p>
        ) : (
          <>
            {mensajeLocal && (
              <p className="note ok" role="status">
                {mensajeLocal}
              </p>
            )}

            {errorLocal && (
              <p className="note red" role="alert">
                <b>{errorLocal}</b>
              </p>
            )}

            <div className="campo">
              <span className="mat-etiqueta">
                Materializaciones registradas ({materializacionesSi.length})
              </span>
              <ul
                className="mat-decision-lista"
                aria-label="Materializaciones persistidas del riesgo"
              >
                {materializacionesSi.map((m) => {
                  const badge = badgeDecision(m);
                  const activa = filaActiva?.id === m.id;
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        className={`mat-decision-item${activa ? " activa" : ""}`}
                        aria-pressed={activa}
                        onClick={() => {
                          setErrorLocal(null);
                          setMensajeLocal(null);
                          setIdSeleccionado(m.id);
                        }}
                      >
                        <div className="mat-decision-main">
                          <b>
                            #{m.id} · {m.fecha ?? "Sin fecha"}
                          </b>
                          <span className="sub">
                            {m.edicion != null ? `Ed. ${m.edicion}` : `Edición #${m.idEdicion}`}
                            {m.codigoPlanContingencia ? ` · PC ${m.codigoPlanContingencia}` : ""}
                          </span>
                        </div>
                        <span className={`gr-badge ${badge.clase}`}>{badge.texto}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {filaActiva && (
              <article
                className="estado-card"
                aria-label="Detalle de la materialización seleccionada"
              >
                <header className="estado-card-head">
                  <h3>
                    Materialización #{filaActiva.id} ({filaActiva.fecha ?? "Sin fecha"})
                  </h3>
                  <span className={`gr-badge ${badgeDecision(filaActiva).clase}`}>
                    {badgeDecision(filaActiva).texto}
                  </span>
                </header>

                <dl className="kv">
                  <div className="kv-item">
                    <dt>Edición</dt>
                    <dd>
                      {filaActiva.edicion != null
                        ? `Ed. ${filaActiva.edicion}`
                        : `ID ${filaActiva.idEdicion}`}
                    </dd>
                  </div>
                  <div className="kv-item">
                    <dt>Plan de contingencia</dt>
                    <dd>
                      {filaActiva.codigoPlanContingencia ??
                        (filaActiva.idPlanContingencia != null
                          ? `PC #${filaActiva.idPlanContingencia}`
                          : "Ninguno")}
                    </dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha de decisión</dt>
                    <dd>{filaActiva.fechaDecision ?? "Sin decidir"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>No conformidad vinculada</dt>
                    <dd>
                      {filaActiva.idNc != null
                        ? filaActiva.codigoNc
                          ? `${filaActiva.codigoNc} (NC #${filaActiva.idNc})`
                          : `NC #${filaActiva.idNc}`
                        : "—"}
                    </dd>
                  </div>
                </dl>

                <div className="campo">
                  <label htmlFor="decision-nc-select">No conformidad existente para vincular</label>
                  {data.ncsDisponibles.length === 0 ? (
                    <p className="sub">
                      No constan no conformidades existentes disponibles para vincular.
                    </p>
                  ) : (
                    <select
                      id="decision-nc-select"
                      value={idNcSeleccionada}
                      disabled={mutacion.isPending}
                      onChange={(e) => setIdNcSeleccionada(e.target.value)}
                    >
                      {ncsDelProyecto.length > 0 && (
                        <optgroup label="Mismo proyecto / expediente">
                          {ncsDelProyecto.map((nc) => (
                            <option key={nc.idNoConformidad} value={String(nc.idNoConformidad)}>
                              {nc.codigo} ({nc.expediente})
                              {nc.descripcion ? ` — ${nc.descripcion.slice(0, 70)}` : ""}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {otrasNcs.length > 0 && (
                        <optgroup label="Otras no conformidades existentes">
                          {otrasNcs.map((nc) => (
                            <option key={nc.idNoConformidad} value={String(nc.idNoConformidad)}>
                              {nc.codigo} ({nc.expediente})
                              {nc.descripcion ? ` — ${nc.descripcion.slice(0, 70)}` : ""}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  )}
                </div>

                <div className="form-actions">
                  <button
                    type="button"
                    className="btn pri"
                    disabled={mutacion.isPending || data.ncsDisponibles.length === 0}
                    onClick={vincularNcExistente}
                  >
                    {mutacion.isPending ? "Guardando…" : "Vincular NC existente"}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={mutacion.isPending}
                    onClick={() => ejecutarDecision({ accion: "no-nc" })}
                  >
                    No requiere NC
                  </button>
                  <button
                    type="button"
                    className="btn dng-outline"
                    disabled={mutacion.isPending || filaActiva.estadoDecision === "pendiente"}
                    onClick={() => ejecutarDecision({ accion: "revocar" })}
                  >
                    Revocar decisión
                  </button>
                </div>
              </article>
            )}

            <p className="note info" role="note">
              La creación de una nueva no conformidad directamente desde Gestión de Riesgos no está
              disponible en esta fase. Si necesita abrir una nueva no conformidad, créela primero en
              la aplicación de No Conformidades y vuelva a este diálogo para vincularla.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
