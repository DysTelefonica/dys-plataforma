import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useMemo, useState } from "react";
import type { AccionArbol, PlanArbol } from "../shared/arbol";
import {
  type AccionMutadaResponse,
  etiquetaDisparadorPlan,
  type PlanMutadoResponse,
  type TipoPlanRuta,
} from "../shared/planes-escritura";
import { actualizarAccionPlan, actualizarPlan, crearAccionPlan, crearPlan, ErrorApi } from "./api";
import { invalidarCachesRiesgo } from "./FormularioRiesgo";

function fechaHoyIso(): string {
  const ahora = new Date();
  const y = ahora.getFullYear();
  const m = String(ahora.getMonth() + 1).padStart(2, "0");
  const d = String(ahora.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Client-side check matching `Riesgo.FichaRiesgoCompleta` for enabling plan creation. */
export function esRiesgoCompletoParaPlan(riesgo: {
  codigo: string;
  descripcion: string;
  entidadDetecta: string | null;
  fechaDetectado: string | null;
  plazo: string | null;
  coste: string | null;
  calidad: string | null;
  vulnerabilidad: string | null;
  mitigacion: string | null;
}): boolean {
  return Boolean(
    riesgo.codigo.trim() &&
      riesgo.descripcion.trim() &&
      riesgo.entidadDetecta?.trim() &&
      riesgo.fechaDetectado?.trim() &&
      riesgo.plazo?.trim() &&
      riesgo.coste?.trim() &&
      riesgo.calidad?.trim() &&
      riesgo.vulnerabilidad?.trim() &&
      riesgo.mitigacion?.trim(),
  );
}

export type FormularioPlanProps = {
  idProyecto: number;
  idRiesgo: number;
  tipo: TipoPlanRuta;
  planExistente?: PlanArbol;
  onGuardado: (res: PlanMutadoResponse) => void;
  onCancelar: () => void;
};

/** Inline create/edit form for a Mitigation Plan (PM) or Contingency Plan (PC). */
export function FormularioPlan({
  idProyecto,
  idRiesgo,
  tipo,
  planExistente,
  onGuardado,
  onCancelar,
}: FormularioPlanProps) {
  const queryClient = useQueryClient();
  const baseId = useId();
  const esEdicion = Boolean(planExistente);
  const etiquetaCampo = etiquetaDisparadorPlan(tipo);
  const tituloTipo = tipo === "mitigacion" ? "plan de mitigación" : "plan de contingencia";

  const [disparador, setDisparador] = useState(planExistente?.disparador ?? "");
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const mutacion = useMutation({
    mutationFn: () =>
      esEdicion && planExistente
        ? actualizarPlan(idProyecto, idRiesgo, tipo, planExistente.idPlan, {
            disparador: disparador.trim(),
          })
        : crearPlan(idProyecto, idRiesgo, {
            tipo,
            disparador: disparador.trim(),
            fechaActivacion: null,
          }),
    onSuccess: (res) => {
      setErrorForm(null);
      invalidarCachesRiesgo(queryClient, idProyecto, idRiesgo);
      onGuardado(res);
    },
    onError: (err) => {
      setErrorForm(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : `No se ha podido guardar el ${tituloTipo}.`,
      );
    },
  });

  const alEnviar = (e: FormEvent) => {
    e.preventDefault();
    if (!disparador.trim()) {
      setErrorForm(
        tipo === "mitigacion"
          ? "La denominación del plan de mitigación es obligatoria."
          : "El disparador del plan de contingencia es obligatorio.",
      );
      return;
    }
    setErrorForm(null);
    mutacion.mutate();
  };

  return (
    <form className="sec-box" onSubmit={alEnviar} noValidate>
      <h3>
        {esEdicion && planExistente
          ? `Editar ${planExistente.codigo} (${tituloTipo})`
          : `Nuevo ${tituloTipo}`}
      </h3>

      {errorForm && (
        <p className="note red" role="alert">
          <b>{errorForm}</b>
        </p>
      )}

      <div className="form-grid two">
        <div className="campo full">
          <label htmlFor={`${baseId}-disparador`}>{etiquetaCampo} *</label>
          <textarea
            id={`${baseId}-disparador`}
            rows={3}
            value={disparador}
            onChange={(e) => setDisparador(e.target.value)}
            placeholder={
              tipo === "mitigacion"
                ? "Describa la denominación del plan de mitigación…"
                : "Describa la condición o disparador que activa el plan de contingencia…"
            }
            required
          />
        </div>
      </div>

      <div className="form-actions">
        <button type="submit" className="btn pri" disabled={mutacion.isPending}>
          {mutacion.isPending
            ? "Guardando…"
            : esEdicion
              ? "Guardar cambios del plan"
              : tipo === "mitigacion"
                ? "Crear plan de mitigación"
                : "Crear plan de contingencia"}
        </button>
        <button type="button" className="btn" onClick={onCancelar} disabled={mutacion.isPending}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export type FormularioAccionProps = {
  idProyecto: number;
  idRiesgo: number;
  idPlan: number;
  tipo: TipoPlanRuta;
  responsablesAutorizados: readonly string[];
  fechaBaseProyecto?: string | null;
  fechaMaterializado?: string | null;
  accionExistente?: AccionArbol;
  onGuardado: (res: AccionMutadaResponse) => void;
  onCancelar: () => void;
};

/** Inline create/edit form for a PM/PC action with authorized responsibles and chronological date validation. */
export function FormularioAccion({
  idProyecto,
  idRiesgo,
  idPlan,
  tipo,
  responsablesAutorizados,
  fechaBaseProyecto,
  fechaMaterializado,
  accionExistente,
  onGuardado,
  onCancelar,
}: FormularioAccionProps) {
  const queryClient = useQueryClient();
  const baseId = useId();
  const esEdicion = Boolean(accionExistente);
  const hoyIso = fechaHoyIso();

  const opcionesResponsables = useMemo(() => {
    const lista = [...responsablesAutorizados];
    const actual = accionExistente?.responsable?.trim() ?? "";
    if (
      esEdicion &&
      actual &&
      !lista.some((r) => r.trim().toLowerCase() === actual.toLowerCase())
    ) {
      lista.unshift(actual);
    }
    return lista;
  }, [responsablesAutorizados, accionExistente?.responsable, esEdicion]);

  const [accion, setAccion] = useState(accionExistente?.descripcion ?? "");
  const [responsable, setResponsable] = useState(
    accionExistente?.responsable ?? opcionesResponsables[0] ?? "",
  );
  const [fechaInicio, setFechaInicio] = useState(accionExistente?.fechaInicio ?? "");
  const [fechaFinPrevista, setFechaFinPrevista] = useState(accionExistente?.fechaFinPrevista ?? "");
  const [fechaFinReal, setFechaFinReal] = useState(accionExistente?.fechaFinReal ?? "");
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const vencidaEnVivo =
    Boolean(fechaFinPrevista.trim()) && !fechaFinReal.trim() && fechaFinPrevista.trim() < hoyIso;

  const validarLocal = (): string | null => {
    if (!accion.trim()) return "La descripción de la acción es obligatoria.";
    if (!responsable.trim()) return "Debe seleccionar la persona responsable de la acción.";
    const ini = fechaInicio.trim() || null;
    const prev = fechaFinPrevista.trim() || null;
    const fin = fechaFinReal.trim() || null;

    if (fin && fin > hoyIso) {
      return "La fecha fin real no puede ser posterior a la fecha actual.";
    }
    if (ini && !prev) {
      return "Si se indica la fecha de inicio, la fecha fin prevista es obligatoria.";
    }
    if (ini && prev && prev < ini) {
      return "La fecha fin prevista de la acción no puede ser anterior a la fecha de inicio.";
    }
    if (ini && fechaBaseProyecto && ini < fechaBaseProyecto) {
      return `La fecha de inicio de la acción no puede ser anterior a la fecha de creación de la primera edición del proyecto (${fechaBaseProyecto}).`;
    }
    if (
      tipo === "contingencia" &&
      ini &&
      fechaMaterializado &&
      (esEdicion ? ini !== (accionExistente?.fechaInicio ?? null) : true) &&
      ini < fechaMaterializado
    ) {
      return `La fecha de inicio de la acción de contingencia no puede ser anterior a la fecha de materialización del riesgo (${fechaMaterializado}).`;
    }
    if (fin && !ini) {
      return "Si se indica la fecha fin real, la fecha de inicio es obligatoria.";
    }
    if (fin && ini && fin < ini) {
      return "La fecha fin real no puede ser anterior a la fecha de inicio.";
    }
    return null;
  };

  const mutacion = useMutation({
    mutationFn: () => {
      const cuerpo = {
        accion: accion.trim(),
        responsable: responsable.trim(),
        fechaInicio: fechaInicio.trim() || null,
        fechaFinPrevista: fechaFinPrevista.trim() || null,
        fechaFinReal: fechaFinReal.trim() || null,
      };
      return esEdicion && accionExistente
        ? actualizarAccionPlan(idProyecto, idRiesgo, tipo, idPlan, accionExistente.idAccion, cuerpo)
        : crearAccionPlan(idProyecto, idRiesgo, tipo, idPlan, cuerpo);
    },
    onSuccess: (res) => {
      setErrorForm(null);
      invalidarCachesRiesgo(queryClient, idProyecto, idRiesgo);
      onGuardado(res);
    },
    onError: (err) => {
      setErrorForm(
        err instanceof ErrorApi && err.texto ? err.texto : "No se ha podido guardar la acción.",
      );
    },
  });

  const alEnviar = (e: FormEvent) => {
    e.preventDefault();
    const errLocal = validarLocal();
    if (errLocal) {
      setErrorForm(errLocal);
      return;
    }
    setErrorForm(null);
    mutacion.mutate();
  };

  return (
    <form className="sec-box" onSubmit={alEnviar} noValidate>
      <h3>
        {esEdicion && accionExistente
          ? `Editar acción ${accionExistente.codigo}`
          : `Nueva acción de ${tipo === "mitigacion" ? "mitigación" : "contingencia"}`}
      </h3>

      {errorForm && (
        <p className="note red" role="alert">
          <b>{errorForm}</b>
        </p>
      )}

      {vencidaEnVivo && (
        <p className="note amb" role="status">
          La fecha fin prevista es anterior a hoy y no consta fecha fin real: la acción quedará
          marcada como <b>necesita replanificación</b>.
        </p>
      )}

      <div className="form-grid">
        <div className="campo full">
          <label htmlFor={`${baseId}-accion`}>Descripción de la acción *</label>
          <textarea
            id={`${baseId}-accion`}
            rows={3}
            value={accion}
            onChange={(e) => setAccion(e.target.value)}
            placeholder="Describa la actividad concreta a ejecutar…"
            required
          />
        </div>

        <div className="campo full">
          <label htmlFor={`${baseId}-responsable`}>Responsable de la acción *</label>
          {opcionesResponsables.length > 0 ? (
            <select
              id={`${baseId}-responsable`}
              value={responsable}
              onChange={(e) => setResponsable(e.target.value)}
              required
            >
              <option value="">Seleccione un responsable autorizado…</option>
              {opcionesResponsables.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          ) : (
            <input
              id={`${baseId}-responsable`}
              type="text"
              value={responsable}
              onChange={(e) => setResponsable(e.target.value)}
              placeholder="Nombre de la persona responsable"
              required
            />
          )}
        </div>

        <div className="campo">
          <label htmlFor={`${baseId}-inicio`}>Fecha de inicio</label>
          <input
            id={`${baseId}-inicio`}
            type="date"
            value={fechaInicio}
            onChange={(e) => setFechaInicio(e.target.value)}
          />
          {fechaBaseProyecto && (
            <span className="campo-ayuda">Mínima: {fechaBaseProyecto} (1.ª edición)</span>
          )}
          {tipo === "contingencia" && fechaMaterializado && (
            <span className="campo-ayuda">Materialización del riesgo: {fechaMaterializado}</span>
          )}
        </div>

        <div className="campo">
          <label htmlFor={`${baseId}-prevista`}>
            Fecha fin prevista{fechaInicio.trim() ? " *" : ""}
          </label>
          <input
            id={`${baseId}-prevista`}
            type="date"
            value={fechaFinPrevista}
            onChange={(e) => setFechaFinPrevista(e.target.value)}
          />
          <span className="campo-ayuda">Obligatoria si informa fecha de inicio</span>
        </div>

        <div className="campo">
          <label htmlFor={`${baseId}-real`}>Fecha fin real</label>
          <input
            id={`${baseId}-real`}
            type="date"
            max={hoyIso}
            value={fechaFinReal}
            onChange={(e) => setFechaFinReal(e.target.value)}
          />
          <span className="campo-ayuda">No puede ser posterior a hoy</span>
        </div>
      </div>

      <div className="form-actions">
        <button type="submit" className="btn pri" disabled={mutacion.isPending}>
          {mutacion.isPending
            ? "Guardando…"
            : esEdicion
              ? "Guardar cambios de la acción"
              : "Añadir acción"}
        </button>
        <button type="button" className="btn" onClick={onCancelar} disabled={mutacion.isPending}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
