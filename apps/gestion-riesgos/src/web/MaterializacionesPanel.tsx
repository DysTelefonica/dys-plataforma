import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useMemo, useState } from "react";
import type { PlanArbol } from "../shared/arbol";
import type { FichaRiesgoRespuesta, MaterializacionRiesgo } from "../shared/ficha-riesgo";
import type { Me } from "../shared/me";
import {
  ErrorApi,
  editarMaterializacionRiesgo,
  materializarRiesgo,
  quitarMaterializacionRiesgo,
} from "./api";
import { DecisionNcModal } from "./DecisionNcModal";
import { invalidarCachesRiesgo } from "./FormularioRiesgo";

type RiesgoFicha = FichaRiesgoRespuesta["riesgo"];

function fechaHoyIso(): string {
  const ahora = new Date();
  const y = ahora.getFullYear();
  const m = String(ahora.getMonth() + 1).padStart(2, "0");
  const d = String(ahora.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function normalizar(valor: string | null | undefined): string {
  return (valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function enEstadoAceptacionRiesgo(riesgo: RiesgoFicha): boolean {
  if (normalizar(riesgo.estado).startsWith("aceptado")) return true;
  if (normalizar(riesgo.mitigacion) !== "aceptar") return false;
  return Boolean(
    riesgo.fechaJustificacionAceptacion ||
      riesgo.fechaMitigacionAceptar ||
      riesgo.fechaAprobacionAceptacion ||
      riesgo.fechaRechazoAceptacion,
  );
}

function enEstadoRetiradaRiesgo(riesgo: RiesgoFicha): boolean {
  if (normalizar(riesgo.estado).startsWith("retirado")) return true;
  return Boolean(
    riesgo.fechaRetirado ||
      riesgo.fechaJustificacionRetiro ||
      riesgo.fechaAprobacionRetiro ||
      riesgo.fechaRechazoRetiro,
  );
}

function etiquetaDecisionFila(m: MaterializacionRiesgo): { clase: string; texto: string } | null {
  if (!m.esMaterializacion) return null;
  if (m.idNc != null) {
    return { clase: "info", texto: `Vinculada a NC #${m.idNc}` };
  }
  if (m.paraNc) {
    return { clase: "info", texto: "Requiere NC" };
  }
  const texto = normalizar(m.paraNcTexto);
  if (texto === "no" || m.fechaDecision != null) {
    return { clase: "ok", texto: "No requiere NC" };
  }
  return { clase: "warn", texto: "Pendiente" };
}

export type MaterializacionesPanelProps = {
  me: Me;
  idProyecto: number;
  riesgo: RiesgoFicha;
  planesPc: readonly PlanArbol[];
  materializaciones: readonly MaterializacionRiesgo[];
  puedeEditar: boolean;
  onExito: (mensaje: string) => void;
  onError: (mensaje: string) => void;
};

export function MaterializacionesPanel({
  me,
  idProyecto,
  riesgo,
  planesPc,
  materializaciones,
  puedeEditar,
  onExito,
  onError,
}: MaterializacionesPanelProps) {
  const queryClient = useQueryClient();
  const esCalidadOAdmin = me.rol === "calidad" || me.rol === "administrador";
  const hoy = fechaHoyIso();

  const enAceptacion = enEstadoAceptacionRiesgo(riesgo);
  const enRetirada = enEstadoRetiradaRiesgo(riesgo);
  const esMaterializado =
    Boolean(riesgo.fechaMaterializado) || normalizar(riesgo.estado) === "materializado";

  const ordenadasCrono = useMemo(
    () =>
      [...materializaciones].sort((a, b) => {
        const fa = a.fecha ?? "0000-00-00";
        const fb = b.fecha ?? "0000-00-00";
        if (fa !== fb) return fa.localeCompare(fb);
        return a.id - b.id;
      }),
    [materializaciones],
  );

  const persistidasSi = useMemo(
    () => ordenadasCrono.filter((m) => m.esMaterializacion && m.id > 0),
    [ordenadasCrono],
  );

  const ultimaMatSi = useMemo(() => {
    if (persistidasSi.length === 0) return null;
    return (
      [...persistidasSi].sort((a, b) => {
        const fa = a.fecha ?? "0000-00-00";
        const fb = b.fecha ?? "0000-00-00";
        if (fa !== fb) return fb.localeCompare(fa);
        return b.id - a.id;
      })[0] ?? null
    );
  }, [persistidasSi]);

  const pcCodigoPorId = useMemo(
    () =>
      new Map(
        planesPc.map((p) => [p.idPlan, `${p.codigo} — ${p.disparador || "Plan de contingencia"}`]),
      ),
    [planesPc],
  );
  const pcCodigoCortoPorId = useMemo(
    () => new Map(planesPc.map((p) => [p.idPlan, p.codigo])),
    [planesPc],
  );

  const [modalMaterializar, setModalMaterializar] = useState(false);
  const [modalEditar, setModalEditar] = useState(false);
  const [confirmarHabilitar, setConfirmarHabilitar] = useState(false);
  const [modalDecisionIdMat, setModalDecisionIdMat] = useState<number | null | undefined>(
    undefined,
  );

  const [fechaForm, setFechaForm] = useState(hoy);
  const [pcForm, setPcForm] = useState<string>("");
  const [errorLocal, setErrorLocal] = useState<string | null>(null);

  const cerrarModales = () => {
    setModalMaterializar(false);
    setModalEditar(false);
    setConfirmarHabilitar(false);
    setErrorLocal(null);
  };

  const trasMutacion = (mensaje: string) => {
    cerrarModales();
    invalidarCachesRiesgo(queryClient, idProyecto, riesgo.idRiesgo);
    void queryClient.invalidateQueries({
      queryKey: ["materializacion-decision", idProyecto, riesgo.idRiesgo],
    });
    void queryClient.invalidateQueries({ queryKey: ["tareas"] });
    void queryClient.invalidateQueries({ queryKey: ["tareas-resumen"] });
    onExito(mensaje);
  };

  const trasError = (err: unknown, defecto: string) => {
    const texto = err instanceof ErrorApi && err.texto ? err.texto : defecto;
    setErrorLocal(texto);
    onError(texto);
  };

  const mutMaterializar = useMutation({
    mutationFn: () =>
      materializarRiesgo(idProyecto, riesgo.idRiesgo, {
        fecha: fechaForm,
        idPlanContingencia: pcForm ? Number(pcForm) : null,
      }),
    onSuccess: (res) =>
      trasMutacion(
        `Riesgo ${riesgo.codigo} materializado correctamente con fecha ${res.fechaMaterializado ?? fechaForm}.`,
      ),
    onError: (err) => trasError(err, "No se ha podido materializar el riesgo."),
  });

  const mutEditar = useMutation({
    mutationFn: (idMat: number) =>
      editarMaterializacionRiesgo(idProyecto, riesgo.idRiesgo, idMat, {
        fecha: fechaForm,
        idPlanContingencia: pcForm ? Number(pcForm) : null,
      }),
    onSuccess: () =>
      trasMutacion(
        `Materialización vigente del riesgo ${riesgo.codigo} actualizada correctamente.`,
      ),
    onError: (err) => trasError(err, "No se ha podido actualizar la materialización vigente."),
  });

  const mutQuitar = useMutation({
    mutationFn: () => quitarMaterializacionRiesgo(idProyecto, riesgo.idRiesgo),
    onSuccess: (res) =>
      trasMutacion(
        `Riesgo ${riesgo.codigo} habilitado de nuevo correctamente (estado: ${res.estado}).`,
      ),
    onError: (err) => trasError(err, "No se ha podido volver a habilitar el riesgo."),
  });

  const ocupada = mutMaterializar.isPending || mutEditar.isPending || mutQuitar.isPending;

  const puedeMaterializar = puedeEditar && !enAceptacion && !enRetirada && !esMaterializado;
  const puedeEditarVigente = puedeEditar && ultimaMatSi != null;
  const puedeHabilitar = puedeEditar && esMaterializado;
  const puedeDecidirNc = esCalidadOAdmin && !me.suplantacion && persistidasSi.length > 0;

  const abrirModalMaterializar = () => {
    cerrarModales();
    setFechaForm(hoy);
    // Auto-preselect contingency plan when the risk has exactly one PC (GR-084).
    setPcForm(planesPc.length === 1 ? String(planesPc[0]?.idPlan ?? "") : "");
    setModalMaterializar(true);
  };

  const abrirModalEditar = () => {
    if (!ultimaMatSi) return;
    cerrarModales();
    setFechaForm(ultimaMatSi.fecha ?? hoy);
    setPcForm(ultimaMatSi.idPlanContingencia != null ? String(ultimaMatSi.idPlanContingencia) : "");
    setModalEditar(true);
  };

  const enviarMaterializar = (e: FormEvent) => {
    e.preventDefault();
    if (!fechaForm || fechaForm > hoy) {
      setErrorLocal(`La fecha de materialización no puede ser posterior a hoy (${hoy}).`);
      return;
    }
    setErrorLocal(null);
    mutMaterializar.mutate();
  };

  const enviarEditar = (e: FormEvent) => {
    e.preventDefault();
    if (!ultimaMatSi) return;
    if (!fechaForm || fechaForm > hoy) {
      setErrorLocal(`La fecha de materialización no puede ser posterior a hoy (${hoy}).`);
      return;
    }
    setErrorLocal(null);
    mutEditar.mutate(ultimaMatSi.id);
  };

  return (
    <div className="tareas-grupos">
      <article className="estado-card" aria-label="Panel de materialización del riesgo">
        <header className="estado-card-head">
          <h3>Materialización del riesgo</h3>
          <span className={`gr-badge ${esMaterializado ? "err" : "neu"}`}>
            {esMaterializado ? "Materializado" : "No materializado"}
          </span>
        </header>

        <dl className="kv">
          <div className="kv-item">
            <dt>Fecha de materialización</dt>
            <dd>{riesgo.fechaMaterializado ?? "—"}</dd>
          </div>
          <div className="kv-item">
            <dt>Fecha de cierre</dt>
            <dd>{riesgo.fechaCerrado ?? "—"}</dd>
          </div>
        </dl>

        {(puedeMaterializar || puedeEditarVigente || puedeHabilitar || puedeDecidirNc) && (
          <div className="plan-actions">
            {puedeMaterializar && (
              <button
                type="button"
                className="btn pri tarea-accion"
                disabled={ocupada}
                onClick={abrirModalMaterializar}
              >
                Materializar riesgo
              </button>
            )}
            {puedeEditarVigente && (
              <button
                type="button"
                className="btn tarea-accion"
                disabled={ocupada}
                onClick={abrirModalEditar}
              >
                Editar materialización vigente
              </button>
            )}
            {puedeHabilitar && (
              <button
                type="button"
                className="btn dng-outline tarea-accion"
                disabled={ocupada}
                onClick={() => {
                  cerrarModales();
                  setConfirmarHabilitar(true);
                }}
              >
                Volver a habilitar riesgo
              </button>
            )}
            {puedeDecidirNc && (
              <button
                type="button"
                className="btn pri tarea-accion"
                disabled={ocupada}
                onClick={() => setModalDecisionIdMat(null)}
              >
                Decidir NC…
              </button>
            )}
          </div>
        )}

        {confirmarHabilitar && (
          <div
            className="confirm-box warn"
            role="alertdialog"
            aria-label="Confirmar habilitación del riesgo"
          >
            <p>
              <b>¿Desea volver a habilitar el riesgo {riesgo.codigo}?</b> El riesgo dejará de estar
              en estado «Materializado», se recalcularán su estado y necesidad de plan de
              contingencia, y se registrará el evento de habilitación en el historial.
            </p>
            {errorLocal && (
              <p className="note red" role="alert">
                <b>{errorLocal}</b>
              </p>
            )}
            <div className="form-actions">
              <button
                type="button"
                className="btn pri"
                disabled={ocupada}
                onClick={() => mutQuitar.mutate()}
              >
                {mutQuitar.isPending ? "Habilitando…" : "Confirmar habilitación"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={ocupada}
                onClick={() => setConfirmarHabilitar(false)}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        <h4>Historial de materializaciones y habilitaciones</h4>
        {ordenadasCrono.length === 0 ? (
          <p className="sub">No constan materializaciones registradas para este riesgo.</p>
        ) : (
          <div className="tabla-wrap">
            <table className="hist">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Edición</th>
                  <th scope="col">Evento</th>
                  <th scope="col">Plan de contingencia</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Decisión NC</th>
                  <th scope="col">Fecha decisión</th>
                  {puedeDecidirNc && <th scope="col">Acción</th>}
                </tr>
              </thead>
              <tbody>
                {ordenadasCrono.map((m) => {
                  const decision = etiquetaDecisionFila(m);
                  const pcTexto =
                    m.idPlanContingencia != null
                      ? (pcCodigoCortoPorId.get(m.idPlanContingencia) ??
                        `PC #${m.idPlanContingencia}`)
                      : "—";
                  return (
                    <tr key={m.id}>
                      <td>{m.fecha ?? "—"}</td>
                      <td>{m.edicion != null ? `Ed. ${m.edicion}` : `ID ${m.idEdicion}`}</td>
                      <td>
                        <span className={`gr-badge ${m.esMaterializacion ? "err" : "ok"}`}>
                          {m.esMaterializacion ? "Materializado" : "Habilitado"}
                        </span>
                      </td>
                      <td>{pcTexto}</td>
                      <td>{m.estado ?? "—"}</td>
                      <td>
                        {decision ? (
                          <span className={`gr-badge ${decision.clase}`}>{decision.texto}</span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>{m.fechaDecision ?? "—"}</td>
                      {puedeDecidirNc && (
                        <td>
                          {m.esMaterializacion && m.id > 0 ? (
                            <button
                              type="button"
                              className="btn tarea-accion"
                              onClick={() => setModalDecisionIdMat(m.id)}
                            >
                              Decidir NC…
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </article>

      {modalMaterializar && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-materializar-titulo"
        >
          <div className="modal-panel">
            <header className="modal-head">
              <div>
                <h2 id="modal-materializar-titulo">Materializar riesgo {riesgo.codigo}</h2>
                <p className="sub">
                  Registre la fecha de materialización y, si procede, el plan de contingencia
                  asociado.
                </p>
              </div>
              <button
                type="button"
                className="btn"
                disabled={ocupada}
                onClick={() => setModalMaterializar(false)}
              >
                Cerrar
              </button>
            </header>

            {errorLocal && (
              <p className="note red" role="alert">
                <b>{errorLocal}</b>
              </p>
            )}

            <form className="tareas-grupos" onSubmit={enviarMaterializar} noValidate>
              <div className="campo">
                <label htmlFor="mat-fecha">Fecha de materialización *</label>
                <input
                  id="mat-fecha"
                  type="date"
                  required
                  max={hoy}
                  value={fechaForm}
                  onChange={(e) => setFechaForm(e.target.value)}
                />
              </div>
              <div className="campo">
                <label htmlFor="mat-pc">Plan de contingencia</label>
                <select id="mat-pc" value={pcForm} onChange={(e) => setPcForm(e.target.value)}>
                  <option value="">(Ninguno)</option>
                  {planesPc.map((pc) => (
                    <option key={pc.idPlan} value={String(pc.idPlan)}>
                      {pcCodigoPorId.get(pc.idPlan) ?? pc.codigo}
                    </option>
                  ))}
                </select>
                {planesPc.length === 1 && (
                  <span className="campo-ayuda">
                    Preseleccionado automáticamente al ser el único plan de contingencia del riesgo.
                  </span>
                )}
              </div>
              <div className="form-actions">
                <button type="submit" className="btn pri" disabled={ocupada}>
                  {mutMaterializar.isPending ? "Materializando…" : "Confirmar materialización"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={ocupada}
                  onClick={() => setModalMaterializar(false)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalEditar && ultimaMatSi && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-editar-mat-titulo"
        >
          <div className="modal-panel">
            <header className="modal-head">
              <div>
                <h2 id="modal-editar-mat-titulo">
                  Editar materialización vigente ({riesgo.codigo})
                </h2>
                <p className="sub">
                  Registro vigente #{ultimaMatSi.id} · Solo se puede modificar la materialización
                  más reciente.
                </p>
              </div>
              <button
                type="button"
                className="btn"
                disabled={ocupada}
                onClick={() => setModalEditar(false)}
              >
                Cerrar
              </button>
            </header>

            {errorLocal && (
              <p className="note red" role="alert">
                <b>{errorLocal}</b>
              </p>
            )}

            <form className="tareas-grupos" onSubmit={enviarEditar} noValidate>
              <div className="campo">
                <label htmlFor="edit-mat-fecha">Fecha de materialización *</label>
                <input
                  id="edit-mat-fecha"
                  type="date"
                  required
                  max={hoy}
                  value={fechaForm}
                  onChange={(e) => setFechaForm(e.target.value)}
                />
              </div>
              <div className="campo">
                <label htmlFor="edit-mat-pc">Plan de contingencia</label>
                <select id="edit-mat-pc" value={pcForm} onChange={(e) => setPcForm(e.target.value)}>
                  <option value="">(Ninguno)</option>
                  {planesPc.map((pc) => (
                    <option key={pc.idPlan} value={String(pc.idPlan)}>
                      {pcCodigoPorId.get(pc.idPlan) ?? pc.codigo}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-actions">
                <button type="submit" className="btn pri" disabled={ocupada}>
                  {mutEditar.isPending ? "Guardando…" : "Guardar cambios"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={ocupada}
                  onClick={() => setModalEditar(false)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalDecisionIdMat !== undefined && (
        <DecisionNcModal
          idProyecto={idProyecto}
          idRiesgo={riesgo.idRiesgo}
          idMatInicial={modalDecisionIdMat}
          onCerrar={() => setModalDecisionIdMat(undefined)}
          onGuardado={(msg) => onExito(msg)}
        />
      )}
    </div>
  );
}
