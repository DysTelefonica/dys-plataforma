import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import type { AccionVisado, EstadoRiesgoMutadoResponse } from "../shared/estados-riesgo";
import type { FichaRiesgoRespuesta } from "../shared/ficha-riesgo";
import type { Me } from "../shared/me";
import type { MitigacionOpcion } from "../shared/riesgos-escritura";
import {
  cancelarAceptacionRiesgo,
  cancelarRetiradaRiesgo,
  ErrorApi,
  proponerAceptacionRiesgo,
  proponerRetiradaRiesgo,
  visarAceptacionRiesgo,
  visarRetiradaRiesgo,
} from "./api";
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

function estadoAceptacionActual(
  riesgo: RiesgoFicha,
): "ninguno" | "AceptadoSinVisar" | "Aceptado" | "AceptadoRechazado" {
  const est = normalizar(riesgo.estado);
  const esMitAceptar = normalizar(riesgo.mitigacion) === "aceptar";
  const tieneFechas = Boolean(
    riesgo.fechaJustificacionAceptacion ||
      riesgo.fechaMitigacionAceptar ||
      riesgo.fechaAprobacionAceptacion ||
      riesgo.fechaRechazoAceptacion,
  );
  if (est === "aceptado" || (esMitAceptar && riesgo.fechaAprobacionAceptacion)) return "Aceptado";
  if (est === "aceptadorechazado" || (esMitAceptar && riesgo.fechaRechazoAceptacion)) {
    return "AceptadoRechazado";
  }
  if (est === "aceptadosinvisar" || (esMitAceptar && tieneFechas)) return "AceptadoSinVisar";
  return "ninguno";
}

function estadoRetiradaActual(
  riesgo: RiesgoFicha,
): "ninguno" | "RetiradoSinVisar" | "Retirado" | "RetiradoRechazado" {
  const est = normalizar(riesgo.estado);
  const tieneFechas = Boolean(
    riesgo.fechaRetirado ||
      riesgo.fechaJustificacionRetiro ||
      riesgo.fechaAprobacionRetiro ||
      riesgo.fechaRechazoRetiro,
  );
  if (est === "retirado" || riesgo.fechaAprobacionRetiro) return "Retirado";
  if (est === "retiradorechazado" || riesgo.fechaRechazoRetiro) return "RetiradoRechazado";
  if (est === "retiradosinvisar" || tieneFechas) return "RetiradoSinVisar";
  return "ninguno";
}

type ConfirmacionVisado = {
  flujo: "aceptacion" | "retirada";
  accion: AccionVisado;
  titulo: string;
  descripcion: string;
  etiquetaBoton: string;
  pedirFecha: boolean;
  peligroso?: boolean;
};

export type EstadosRiesgoPanelProps = {
  me: Me;
  idProyecto: number;
  riesgo: RiesgoFicha;
  fechaEdicion: string | null;
  puedeEditar: boolean;
  estrategiasMitigacion: readonly MitigacionOpcion[];
  onExito: (mensaje: string) => void;
  onError: (mensaje: string) => void;
};

export function EstadosRiesgoPanel({
  me,
  idProyecto,
  riesgo,
  fechaEdicion,
  puedeEditar,
  estrategiasMitigacion,
  onExito,
  onError,
}: EstadosRiesgoPanelProps) {
  const queryClient = useQueryClient();
  const esCalidadOAdmin = me.rol === "calidad" || me.rol === "administrador";
  const hoy = fechaHoyIso();

  const estadoAcept = estadoAceptacionActual(riesgo);
  const estadoRet = estadoRetiradaActual(riesgo);
  const enAceptacion = estadoAcept !== "ninguno";
  const enRetirada = estadoRet !== "ninguno";
  const esMaterializado =
    Boolean(riesgo.fechaMaterializado) || normalizar(riesgo.estado) === "materializado";
  const esIncompleto = normalizar(riesgo.estado) === "incompleto" || riesgo.incompleto;

  const opcionesMitigacionAlternativas = estrategiasMitigacion
    .map((e) => e.valor)
    .filter((v) => normalizar(v) !== "aceptar");
  const alternativasFinales =
    opcionesMitigacionAlternativas.length > 0
      ? opcionesMitigacionAlternativas
      : ["Mitigar", "Evitar", "Transferir"];

  // Acceptance forms/dialogs state
  const [formAceptAbierto, setFormAceptAbierto] = useState(false);
  const [justificacionAcept, setJustificacionAcept] = useState(
    riesgo.justificacionAceptacion ?? "",
  );
  const [fechaAcept, setFechaAcept] = useState(hoy);
  const [confirmarCancelAcept, setConfirmarCancelAcept] = useState(false);
  const [nuevaMitigacion, setNuevaMitigacion] = useState(alternativasFinales[0] ?? "Mitigar");

  // Retirement forms/dialogs state
  const [formRetAbierto, setFormRetAbierto] = useState(false);
  const [fechaRetiro, setFechaRetiro] = useState(riesgo.fechaRetirado ?? hoy);
  const [justificacionRet, setJustificacionRet] = useState(riesgo.justificacionRetiro ?? "");
  const [confirmarCancelRet, setConfirmarCancelRet] = useState(false);

  // Shared Calidad decision dialog state
  const [visadoPendiente, setVisadoPendiente] = useState<ConfirmacionVisado | null>(null);
  const [fechaVisado, setFechaVisado] = useState(hoy);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);

  const cerrarTodo = () => {
    setFormAceptAbierto(false);
    setConfirmarCancelAcept(false);
    setFormRetAbierto(false);
    setConfirmarCancelRet(false);
    setVisadoPendiente(null);
    setErrorLocal(null);
  };

  const trasMutacion = (_res: EstadoRiesgoMutadoResponse, mensaje: string) => {
    cerrarTodo();
    invalidarCachesRiesgo(queryClient, idProyecto, riesgo.idRiesgo);
    onExito(mensaje);
  };

  const trasError = (err: unknown, defecto: string) => {
    const texto = err instanceof ErrorApi && err.texto ? err.texto : defecto;
    setErrorLocal(texto);
    onError(texto);
  };

  const mutProponerAcept = useMutation({
    mutationFn: () =>
      proponerAceptacionRiesgo(idProyecto, riesgo.idRiesgo, {
        justificacion: justificacionAcept.trim(),
        fecha: fechaAcept,
      }),
    onSuccess: (res) =>
      trasMutacion(
        res,
        `Aceptación del riesgo ${riesgo.codigo} propuesta correctamente (estado: ${res.estado}).`,
      ),
    onError: (err) => trasError(err, "No se ha podido proponer la aceptación del riesgo."),
  });

  const mutCancelarAcept = useMutation({
    mutationFn: () =>
      cancelarAceptacionRiesgo(idProyecto, riesgo.idRiesgo, {
        nuevaMitigacion,
      }),
    onSuccess: (res) =>
      trasMutacion(
        res,
        `Aceptación cancelada y estrategia cambiada a «${nuevaMitigacion}» (estado: ${res.estado}).`,
      ),
    onError: (err) => trasError(err, "No se ha podido cancelar la aceptación del riesgo."),
  });

  const mutVisarAcept = useMutation({
    mutationFn: (datos: { accion: AccionVisado; fecha?: string }) =>
      visarAceptacionRiesgo(idProyecto, riesgo.idRiesgo, datos),
    onSuccess: (res, vars) => {
      const mensajes: Record<AccionVisado, string> = {
        aprobar: `Aceptación del riesgo ${riesgo.codigo} aprobada por Calidad.`,
        rechazar: `Aceptación del riesgo ${riesgo.codigo} rechazada por Calidad.`,
        "quitar-aprobacion": `Aprobación de aceptación retirada; el riesgo vuelve a AceptadoSinVisar.`,
        "quitar-rechazo": `Rechazo de aceptación retirado; el riesgo vuelve a AceptadoSinVisar.`,
      };
      trasMutacion(res, mensajes[vars.accion]);
    },
    onError: (err) => trasError(err, "No se ha podido registrar el visado de aceptación."),
  });

  const mutProponerRet = useMutation({
    mutationFn: () =>
      proponerRetiradaRiesgo(idProyecto, riesgo.idRiesgo, {
        fechaRetirado: fechaRetiro,
        justificacion: justificacionRet.trim(),
      }),
    onSuccess: (res) =>
      trasMutacion(
        res,
        `Retirada del riesgo ${riesgo.codigo} propuesta correctamente (estado: ${res.estado}).`,
      ),
    onError: (err) => trasError(err, "No se ha podido proponer la retirada del riesgo."),
  });

  const mutCancelarRet = useMutation({
    mutationFn: () => cancelarRetiradaRiesgo(idProyecto, riesgo.idRiesgo),
    onSuccess: (res) =>
      trasMutacion(
        res,
        `Riesgo ${riesgo.codigo} reactivado correctamente (estado: ${res.estado}).`,
      ),
    onError: (err) => trasError(err, "No se ha podido reactivar el riesgo."),
  });

  const mutVisarRet = useMutation({
    mutationFn: (datos: { accion: AccionVisado; fecha?: string }) =>
      visarRetiradaRiesgo(idProyecto, riesgo.idRiesgo, datos),
    onSuccess: (res, vars) => {
      const cerradas = res.accionesCerradas ?? 0;
      const detalleCerradas =
        cerradas > 0
          ? ` Se han cerrado automáticamente ${cerradas} ${cerradas === 1 ? "acción abierta" : "acciones abiertas"} de PM/PC.`
          : "";
      const mensajes: Record<AccionVisado, string> = {
        aprobar: `Retirada del riesgo ${riesgo.codigo} aprobada por Calidad.${detalleCerradas}`,
        rechazar: `Retirada del riesgo ${riesgo.codigo} rechazada por Calidad.`,
        "quitar-aprobacion":
          "Aprobación de retirada deshecha; el riesgo vuelve a RetiradoSinVisar.",
        "quitar-rechazo": "Rechazo de retirada deshecho; el riesgo vuelve a RetiradoSinVisar.",
      };
      trasMutacion(res, mensajes[vars.accion]);
    },
    onError: (err) => trasError(err, "No se ha podido registrar el visado de retirada."),
  });

  const ocupada =
    mutProponerAcept.isPending ||
    mutCancelarAcept.isPending ||
    mutVisarAcept.isPending ||
    mutProponerRet.isPending ||
    mutCancelarRet.isPending ||
    mutVisarRet.isPending;

  const puedeProponerAceptacion =
    puedeEditar && !esIncompleto && !enRetirada && !esMaterializado && estadoAcept !== "Aceptado";
  const puedeProponerRetirada = puedeEditar && !enAceptacion && estadoRet !== "Retirado";

  const enviarPropuestaAceptacion = (e: FormEvent) => {
    e.preventDefault();
    const justTrim = justificacionAcept.trim();
    if (!justTrim) {
      setErrorLocal("La justificación de aceptación del riesgo es obligatoria.");
      return;
    }
    if (
      estadoAcept === "AceptadoRechazado" &&
      normalizar(justTrim) === normalizar(riesgo.justificacionAceptacion)
    ) {
      setErrorLocal(
        "Tras un rechazo de Calidad, debe aportar una justificación distinta de la anterior.",
      );
      return;
    }
    if (!fechaAcept || fechaAcept > hoy) {
      setErrorLocal(`La fecha de solicitud no puede ser posterior a hoy (${hoy}).`);
      return;
    }
    setErrorLocal(null);
    mutProponerAcept.mutate();
  };

  const enviarPropuestaRetirada = (e: FormEvent) => {
    e.preventDefault();
    if (!justificacionRet.trim()) {
      setErrorLocal("La justificación de retirada del riesgo es obligatoria.");
      return;
    }
    if (!fechaRetiro || fechaRetiro > hoy) {
      setErrorLocal(`La fecha de retirada no puede ser posterior a hoy (${hoy}).`);
      return;
    }
    if (fechaEdicion && fechaRetiro < fechaEdicion) {
      setErrorLocal(
        `La fecha de retirada no puede ser anterior a la fecha de la edición activa (${fechaEdicion}).`,
      );
      return;
    }
    setErrorLocal(null);
    mutProponerRet.mutate();
  };

  const confirmarVisado = () => {
    if (!visadoPendiente) return;
    if (visadoPendiente.pedirFecha && (!fechaVisado || fechaVisado > hoy)) {
      setErrorLocal(`La fecha de visado no puede ser posterior a hoy (${hoy}).`);
      return;
    }
    setErrorLocal(null);
    const payload: { accion: AccionVisado; fecha?: string } = {
      accion: visadoPendiente.accion,
      ...(visadoPendiente.pedirFecha ? { fecha: fechaVisado } : {}),
    };
    if (visadoPendiente.flujo === "aceptacion") {
      mutVisarAcept.mutate(payload);
    } else {
      mutVisarRet.mutate(payload);
    }
  };

  const badgeAcept =
    estadoAcept === "Aceptado"
      ? { clase: "ok", texto: "Aceptación aprobada" }
      : estadoAcept === "AceptadoSinVisar"
        ? { clase: "warn", texto: "Pendiente de visado" }
        : estadoAcept === "AceptadoRechazado"
          ? { clase: "err", texto: "Aceptación rechazada" }
          : { clase: "neu", texto: "Sin solicitud" };

  const badgeRet =
    estadoRet === "Retirado"
      ? { clase: "ok", texto: "Retirada aprobada" }
      : estadoRet === "RetiradoSinVisar"
        ? { clase: "warn", texto: "Retirada sin visar" }
        : estadoRet === "RetiradoRechazado"
          ? { clase: "err", texto: "Retirada rechazada" }
          : { clase: "neu", texto: "Riesgo activo" };

  return (
    <div className="tareas-grupos">
      {errorLocal && (
        <p className="note red" role="alert">
          <b>{errorLocal}</b>
        </p>
      )}

      {visadoPendiente && (
        <div
          className={`confirm-box${visadoPendiente.peligroso ? "" : " warn"}`}
          role="alertdialog"
          aria-label={visadoPendiente.titulo}
        >
          <p>
            <b>{visadoPendiente.titulo}</b>
          </p>
          <p>{visadoPendiente.descripcion}</p>
          {visadoPendiente.pedirFecha && (
            <div className="campo">
              <label htmlFor="visado-fecha-ficha">Fecha de visado *</label>
              <input
                id="visado-fecha-ficha"
                type="date"
                max={hoy}
                value={fechaVisado}
                onChange={(e) => setFechaVisado(e.target.value)}
              />
            </div>
          )}
          <div className="form-actions">
            <button
              type="button"
              className={`btn ${visadoPendiente.peligroso ? "dng" : "pri"}`}
              disabled={ocupada}
              onClick={confirmarVisado}
            >
              {ocupada ? "Guardando…" : visadoPendiente.etiquetaBoton}
            </button>
            <button
              type="button"
              className="btn"
              disabled={ocupada}
              onClick={() => setVisadoPendiente(null)}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      <div className="estados-grid">
        {/* Acceptance panel */}
        <article className="estado-card" aria-label="Panel de mitigación y aceptación del riesgo">
          <header className="estado-card-head">
            <h3>Mitigación / Aceptación</h3>
            <span className={`gr-badge ${badgeAcept.clase}`}>{badgeAcept.texto}</span>
          </header>

          <dl className="kv">
            <div className="kv-item full">
              <dt>Justificación de aceptación</dt>
              <dd>{riesgo.justificacionAceptacion ?? "—"}</dd>
            </div>
            <div className="kv-item">
              <dt>Fecha solicitud</dt>
              <dd>{riesgo.fechaJustificacionAceptacion ?? "—"}</dd>
            </div>
            <div className="kv-item">
              <dt>Decisión de Calidad</dt>
              <dd>
                {riesgo.fechaAprobacionAceptacion
                  ? `Aprobada (${riesgo.fechaAprobacionAceptacion})`
                  : riesgo.fechaRechazoAceptacion
                    ? `Rechazada (${riesgo.fechaRechazoAceptacion})`
                    : enAceptacion
                      ? "Pendiente de visado"
                      : "—"}
              </dd>
            </div>
          </dl>

          {puedeEditar && (
            <div className="plan-actions">
              {puedeProponerAceptacion && (
                <button
                  type="button"
                  className="btn pri tarea-accion"
                  disabled={ocupada}
                  onClick={() => {
                    cerrarTodo();
                    setJustificacionAcept(riesgo.justificacionAceptacion ?? "");
                    setFechaAcept(hoy);
                    setFormAceptAbierto(true);
                  }}
                >
                  {estadoAcept === "AceptadoRechazado"
                    ? "Reenviar aceptación"
                    : "Proponer aceptación"}
                </button>
              )}

              {enAceptacion && (
                <button
                  type="button"
                  className="btn dng-outline tarea-accion"
                  disabled={ocupada}
                  onClick={() => {
                    cerrarTodo();
                    setNuevaMitigacion(alternativasFinales[0] ?? "Mitigar");
                    setConfirmarCancelAcept(true);
                  }}
                >
                  Cambiar mitigación
                </button>
              )}

              {esCalidadOAdmin && estadoAcept === "AceptadoSinVisar" && (
                <>
                  <button
                    type="button"
                    className="btn pri tarea-accion"
                    disabled={ocupada}
                    onClick={() => {
                      cerrarTodo();
                      setFechaVisado(hoy);
                      setVisadoPendiente({
                        flujo: "aceptacion",
                        accion: "aprobar",
                        titulo: `Aprobar aceptación de ${riesgo.codigo}`,
                        descripcion:
                          "Al aprobar la aceptación, el riesgo pasará a estado «Aceptado» y no requerirá plan de contingencia.",
                        etiquetaBoton: "Confirmar aprobación",
                        pedirFecha: true,
                      });
                    }}
                  >
                    Aprobar aceptación
                  </button>
                  <button
                    type="button"
                    className="btn dng-outline tarea-accion"
                    disabled={ocupada}
                    onClick={() => {
                      cerrarTodo();
                      setFechaVisado(hoy);
                      setVisadoPendiente({
                        flujo: "aceptacion",
                        accion: "rechazar",
                        titulo: `Rechazar aceptación de ${riesgo.codigo}`,
                        descripcion:
                          "Al rechazar la aceptación, el riesgo pasará a estado «AceptadoRechazado» y aparecerá en la bandeja de tareas del equipo técnico.",
                        etiquetaBoton: "Confirmar rechazo",
                        pedirFecha: true,
                        peligroso: true,
                      });
                    }}
                  >
                    Rechazar aceptación
                  </button>
                </>
              )}

              {esCalidadOAdmin && estadoAcept === "Aceptado" && (
                <button
                  type="button"
                  className="btn tarea-accion"
                  disabled={ocupada}
                  onClick={() => {
                    cerrarTodo();
                    setVisadoPendiente({
                      flujo: "aceptacion",
                      accion: "quitar-aprobacion",
                      titulo: `Retirar aprobación de aceptación de ${riesgo.codigo}`,
                      descripcion:
                        "El riesgo volverá a quedar pendiente de visado (AceptadoSinVisar).",
                      etiquetaBoton: "Quitar aprobación",
                      pedirFecha: false,
                    });
                  }}
                >
                  Quitar aprobación
                </button>
              )}

              {esCalidadOAdmin && estadoAcept === "AceptadoRechazado" && (
                <button
                  type="button"
                  className="btn tarea-accion"
                  disabled={ocupada}
                  onClick={() => {
                    cerrarTodo();
                    setVisadoPendiente({
                      flujo: "aceptacion",
                      accion: "quitar-rechazo",
                      titulo: `Retirar rechazo de aceptación de ${riesgo.codigo}`,
                      descripcion:
                        "El riesgo volverá a quedar pendiente de visado (AceptadoSinVisar).",
                      etiquetaBoton: "Quitar rechazo",
                      pedirFecha: false,
                    });
                  }}
                >
                  Quitar rechazo
                </button>
              )}
            </div>
          )}

          {formAceptAbierto && (
            <form
              className="tareas-grupos"
              onSubmit={enviarPropuestaAceptacion}
              aria-label="Formulario de propuesta de aceptación"
              noValidate
            >
              <div className="campo">
                <label htmlFor="acept-fecha">Fecha de solicitud *</label>
                <input
                  id="acept-fecha"
                  type="date"
                  required
                  max={hoy}
                  value={fechaAcept}
                  onChange={(e) => setFechaAcept(e.target.value)}
                />
              </div>
              <div className="campo">
                <label htmlFor="acept-justificacion">Justificación de aceptación *</label>
                <textarea
                  id="acept-justificacion"
                  required
                  rows={3}
                  value={justificacionAcept}
                  onChange={(e) => setJustificacionAcept(e.target.value)}
                  placeholder="Explique por qué se propone aceptar este riesgo sin plan de mitigación…"
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn pri" disabled={ocupada}>
                  {mutProponerAcept.isPending ? "Enviando…" : "Enviar propuesta de aceptación"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={ocupada}
                  onClick={() => setFormAceptAbierto(false)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {confirmarCancelAcept && (
            <div
              className="confirm-box warn"
              role="alertdialog"
              aria-label="Confirmar cambio de estrategia de mitigación"
            >
              <p>
                <b>¿Desea cancelar la aceptación de {riesgo.codigo}?</b> Se borrarán la
                justificación y las fechas de aceptación, y se recalculará el estado del riesgo.
              </p>
              <div className="campo">
                <label htmlFor="acept-nueva-mitigacion">Nueva estrategia de mitigación *</label>
                <select
                  id="acept-nueva-mitigacion"
                  value={nuevaMitigacion}
                  onChange={(e) => setNuevaMitigacion(e.target.value)}
                >
                  {alternativasFinales.map((opcion) => (
                    <option key={opcion} value={opcion}>
                      {opcion}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn pri"
                  disabled={ocupada}
                  onClick={() => mutCancelarAcept.mutate()}
                >
                  {mutCancelarAcept.isPending ? "Guardando…" : "Confirmar cambio de mitigación"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={ocupada}
                  onClick={() => setConfirmarCancelAcept(false)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </article>

        {/* Retirement panel */}
        <article className="estado-card" aria-label="Panel de retirada del riesgo">
          <header className="estado-card-head">
            <h3>Retirada del riesgo</h3>
            <span className={`gr-badge ${badgeRet.clase}`}>{badgeRet.texto}</span>
          </header>

          <dl className="kv">
            <div className="kv-item">
              <dt>Fecha de retirada</dt>
              <dd>{riesgo.fechaRetirado ?? "—"}</dd>
            </div>
            <div className="kv-item">
              <dt>Decisión de Calidad</dt>
              <dd>
                {riesgo.fechaAprobacionRetiro
                  ? `Aprobada (${riesgo.fechaAprobacionRetiro})`
                  : riesgo.fechaRechazoRetiro
                    ? `Rechazada (${riesgo.fechaRechazoRetiro})`
                    : enRetirada
                      ? "Pendiente de visado"
                      : "—"}
              </dd>
            </div>
            <div className="kv-item full">
              <dt>Justificación de retirada</dt>
              <dd>{riesgo.justificacionRetiro ?? "—"}</dd>
            </div>
          </dl>

          {puedeEditar && (
            <div className="plan-actions">
              {puedeProponerRetirada && (
                <button
                  type="button"
                  className="btn pri tarea-accion"
                  disabled={ocupada}
                  onClick={() => {
                    cerrarTodo();
                    setFechaRetiro(riesgo.fechaRetirado ?? hoy);
                    setJustificacionRet(riesgo.justificacionRetiro ?? "");
                    setFormRetAbierto(true);
                  }}
                >
                  {estadoRet === "RetiradoRechazado" ? "Reenviar retirada" : "Proponer retirada"}
                </button>
              )}

              {enRetirada && (
                <button
                  type="button"
                  className="btn dng-outline tarea-accion"
                  disabled={ocupada}
                  onClick={() => {
                    cerrarTodo();
                    setConfirmarCancelRet(true);
                  }}
                >
                  Reactivar riesgo
                </button>
              )}

              {esCalidadOAdmin && estadoRet === "RetiradoSinVisar" && (
                <>
                  <button
                    type="button"
                    className="btn pri tarea-accion"
                    disabled={ocupada}
                    onClick={() => {
                      cerrarTodo();
                      setFechaVisado(hoy);
                      setVisadoPendiente({
                        flujo: "retirada",
                        accion: "aprobar",
                        titulo: `Aprobar retirada de ${riesgo.codigo}`,
                        descripcion:
                          "Al aprobar la retirada, el riesgo pasará a estado «Retirado» y se cerrarán automáticamente todas las acciones abiertas de sus planes de mitigación y contingencia con la fecha de visado.",
                        etiquetaBoton: "Confirmar aprobación de retirada",
                        pedirFecha: true,
                      });
                    }}
                  >
                    Aprobar retirada
                  </button>
                  <button
                    type="button"
                    className="btn dng-outline tarea-accion"
                    disabled={ocupada}
                    onClick={() => {
                      cerrarTodo();
                      setFechaVisado(hoy);
                      setVisadoPendiente({
                        flujo: "retirada",
                        accion: "rechazar",
                        titulo: `Rechazar retirada de ${riesgo.codigo}`,
                        descripcion:
                          "Al rechazar la retirada, el riesgo pasará a estado «RetiradoRechazado» y aparecerá en la bandeja de tareas del equipo técnico.",
                        etiquetaBoton: "Confirmar rechazo de retirada",
                        pedirFecha: true,
                        peligroso: true,
                      });
                    }}
                  >
                    Rechazar retirada
                  </button>
                </>
              )}

              {esCalidadOAdmin && estadoRet === "Retirado" && (
                <button
                  type="button"
                  className="btn tarea-accion"
                  disabled={ocupada}
                  onClick={() => {
                    cerrarTodo();
                    setVisadoPendiente({
                      flujo: "retirada",
                      accion: "quitar-aprobacion",
                      titulo: `Retirar aprobación de retirada de ${riesgo.codigo}`,
                      descripcion:
                        "El riesgo volverá a quedar en «RetiradoSinVisar». Las acciones de PM/PC ya cerradas no se reabrirán automáticamente.",
                      etiquetaBoton: "Quitar aprobación de retirada",
                      pedirFecha: false,
                    });
                  }}
                >
                  Quitar aprobación
                </button>
              )}

              {esCalidadOAdmin && estadoRet === "RetiradoRechazado" && (
                <button
                  type="button"
                  className="btn tarea-accion"
                  disabled={ocupada}
                  onClick={() => {
                    cerrarTodo();
                    setVisadoPendiente({
                      flujo: "retirada",
                      accion: "quitar-rechazo",
                      titulo: `Retirar rechazo de retirada de ${riesgo.codigo}`,
                      descripcion: "El riesgo volverá a quedar en «RetiradoSinVisar».",
                      etiquetaBoton: "Quitar rechazo de retirada",
                      pedirFecha: false,
                    });
                  }}
                >
                  Quitar rechazo
                </button>
              )}
            </div>
          )}

          {formRetAbierto && (
            <form
              className="tareas-grupos"
              onSubmit={enviarPropuestaRetirada}
              aria-label="Formulario de propuesta de retirada"
              noValidate
            >
              <div className="campo">
                <label htmlFor="ret-fecha">Fecha de retirada *</label>
                <input
                  id="ret-fecha"
                  type="date"
                  required
                  min={fechaEdicion ?? undefined}
                  max={hoy}
                  value={fechaRetiro}
                  onChange={(e) => setFechaRetiro(e.target.value)}
                />
                {fechaEdicion && (
                  <span className="campo-ayuda">
                    Debe estar comprendida entre la fecha de la edición activa ({fechaEdicion}) y
                    hoy ({hoy}).
                  </span>
                )}
              </div>
              <div className="campo">
                <label htmlFor="ret-justificacion">Justificación de retirada *</label>
                <textarea
                  id="ret-justificacion"
                  required
                  rows={3}
                  value={justificacionRet}
                  onChange={(e) => setJustificacionRet(e.target.value)}
                  placeholder="Indique el motivo por el cual el riesgo ha dejado de aplicar al proyecto…"
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn pri" disabled={ocupada}>
                  {mutProponerRet.isPending ? "Enviando…" : "Enviar propuesta de retirada"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={ocupada}
                  onClick={() => setFormRetAbierto(false)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {confirmarCancelRet && (
            <div
              className="confirm-box warn"
              role="alertdialog"
              aria-label="Confirmar reactivación del riesgo"
            >
              <p>
                <b>¿Desea reactivar el riesgo {riesgo.codigo} y cancelar su retirada?</b> Se
                eliminarán las fechas y justificación de retirada y se recalculará el estado del
                riesgo.
              </p>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn pri"
                  disabled={ocupada}
                  onClick={() => mutCancelarRet.mutate()}
                >
                  {mutCancelarRet.isPending ? "Reactivando…" : "Confirmar reactivación"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={ocupada}
                  onClick={() => setConfirmarCancelRet(false)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
