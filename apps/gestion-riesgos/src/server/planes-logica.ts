/** Pure domain logic for Phase 3 Slice 3B: mitigation/contingency plans, actions, date constraints, and risk prioritization. */

import type { EstadoPlan, TipoPlanRuta } from "../shared/planes-escritura.js";
import { mismoTextoNormalizado } from "./proyectos-escritura-logica.js";
import { esAccionVencida, fechaIso } from "./publicabilidad.js";

const FECHA_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export type CamposFichaRiesgoCompleta = {
  descripcion: string | null | undefined;
  codigoriesgo: string | null | undefined;
  entidaddetecta: string | null | undefined;
  fechadetectado: Date | string | null | undefined;
  plazo: string | null | undefined;
  coste: string | null | undefined;
  calidad: string | null | undefined;
  vulnerabilidad: string | null | undefined;
  mitigacion: string | null | undefined;
};

/**
 * Checks `Riesgo.FichaRiesgoCompleta` (`Riesgo.cls:2821-2884`):
 * all required definition + valuation fields must be populated before creating/editing plans or actions.
 */
export function evaluarFichaRiesgoCompleta(riesgo: CamposFichaRiesgoCompleta): {
  completa: boolean;
  faltantes: string[];
} {
  const faltantes: string[] = [];
  if (!riesgo.descripcion?.trim()) faltantes.push("descripción");
  if (!riesgo.codigoriesgo?.trim()) faltantes.push("código de riesgo");
  if (!riesgo.entidaddetecta?.trim()) faltantes.push("entidad que detecta");
  if (!fechaIso(riesgo.fechadetectado)) faltantes.push("fecha de detección");
  if (!riesgo.plazo?.trim()) faltantes.push("impacto en plazo");
  if (!riesgo.coste?.trim()) faltantes.push("impacto en coste");
  if (!riesgo.calidad?.trim()) faltantes.push("impacto en calidad");
  if (!riesgo.vulnerabilidad?.trim()) faltantes.push("vulnerabilidad");
  if (!riesgo.mitigacion?.trim()) faltantes.push("estrategia de mitigación");
  return { completa: faltantes.length === 0, faltantes };
}

/**
 * Generates the next sequential plan code within a risk (`PM01`, `PM02`, ... / `PC01`, `PC02`, ...).
 * Handles both canonical (`PM01`) and legacy/seeded hyphenated codes (`PM-01`).
 */
export function siguienteCodigoPlan(
  tipo: TipoPlanRuta,
  codigosExistentes: readonly (string | null | undefined)[],
): string {
  const prefijo = tipo === "mitigacion" ? "PM" : "PC";
  const regex = new RegExp(`^${prefijo}-?(\\d+)$`, "i");
  let maxOrdinal = 0;

  for (const raw of codigosExistentes) {
    const limpio = raw?.trim();
    if (!limpio) continue;
    const match = regex.exec(limpio);
    if (match?.[1]) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > maxOrdinal) maxOrdinal = n;
    }
  }

  return `${prefijo}${String(maxOrdinal + 1).padStart(2, "0")}`;
}

/**
 * Generates the next sequential action code within a plan (`AC001`, `AC002`, ...)
 * matching `PMAccion.CodigoAccionNueva` and `PCAccion.CodigoAccionNueva`.
 */
export function siguienteCodigoAccion(
  codigosExistentes: readonly (string | null | undefined)[],
): string {
  let maxOrdinal = 0;

  for (const raw of codigosExistentes) {
    const limpio = raw?.trim();
    if (!limpio) continue;
    const match = /^(?:AC|AM)-?(\d+)$/i.exec(limpio);
    if (match?.[1]) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > maxOrdinal) maxOrdinal = n;
    }
  }

  return `AC${String(maxOrdinal + 1).padStart(3, "0")}`;
}

export type FechasAccionResumen = {
  fechaInicio: string | null;
  fechaFinPrevista: string | null;
  fechaFinReal: string | null;
};

/**
 * Computes plan state matching `PM.ESTADOCalculado` / `PC.ESTADOCalculado`:
 * - 0 actions -> "SinAcciones"
 * - All actions have `fechaFinReal` -> "Finalizado"
 * - Else any action has `fechaInicio` -> "Activo"
 * - Else any action has `fechaFinPrevista` -> "Planificado"
 * - Else -> "Definido"
 */
export function calcularEstadoPlan(acciones: readonly FechasAccionResumen[]): EstadoPlan {
  if (acciones.length === 0) return "SinAcciones";

  let conInicio = 0;
  let conPrevista = 0;
  let conFinReal = 0;

  for (const a of acciones) {
    if (a.fechaInicio) conInicio += 1;
    if (a.fechaFinPrevista) conPrevista += 1;
    if (a.fechaFinReal) conFinReal += 1;
  }

  if (conFinReal === acciones.length) return "Finalizado";
  if (conInicio > 0) return "Activo";
  if (conPrevista > 0) return "Planificado";
  return "Definido";
}

/** Computes derived plan activation (earliest `fechaInicio`) and deactivation (latest `fechaFinReal` when all finished). */
export function calcularFechasPlan(acciones: readonly FechasAccionResumen[]): {
  fechaActivacion: string | null;
  fechaDesactivacion: string | null;
} {
  if (acciones.length === 0) {
    return { fechaActivacion: null, fechaDesactivacion: null };
  }

  let minInicio: string | null = null;
  let maxFinReal: string | null = null;
  let todasFinalizadas = true;

  for (const a of acciones) {
    if (a.fechaInicio && (!minInicio || a.fechaInicio < minInicio)) {
      minInicio = a.fechaInicio;
    }
    if (a.fechaFinReal) {
      if (!maxFinReal || a.fechaFinReal > maxFinReal) {
        maxFinReal = a.fechaFinReal;
      }
    } else {
      todasFinalizadas = false;
    }
  }

  return {
    fechaActivacion: minInicio,
    fechaDesactivacion: todasFinalizadas ? maxFinReal : null,
  };
}

/** Computes informational status label for a single plan action from its dates. */
export function calcularEstadoAccion(accion: FechasAccionResumen): string {
  if (accion.fechaFinReal) return "Finalizada";
  if (accion.fechaInicio) return "Activa";
  if (accion.fechaFinPrevista) return "Planificada";
  return "Definida";
}

/** True when `fechaFinPrevista` is set, `fechaFinReal` is null, and `fechaFinPrevista < hoyIso`. */
export function necesitaReplanificacionAccion(
  accion: { fechaFinPrevista: string | null; fechaFinReal: string | null },
  hoyIso: string,
): boolean {
  return esAccionVencida(accion, hoyIso);
}

export type EntradaValidacionAccion = {
  tipo: TipoPlanRuta;
  esCreacion: boolean;
  accion: string | null | undefined;
  responsable: string | null | undefined;
  responsableAnterior?: string | null;
  responsablesAutorizados: readonly string[];
  fechaInicio: string | null | undefined;
  fechaInicioAnterior?: string | null;
  fechaFinPrevista: string | null | undefined;
  fechaFinReal: string | null | undefined;
  fechaBaseProyecto: string | null | undefined;
  fechaMaterializado: string | null | undefined;
  hoyIso: string;
};

/**
 * Validates plan action fields and chronological constraints matching:
 * - `PMAccion.cls:480-540`
 * - `PCAccion.cls:488-575`
 * - `modAccionFechasHelper.bas:70-130` (#90)
 * - `#255` (fact date `fechaFinReal` cannot be in the future; planned dates may be future)
 */
export function validarAccionPlan(entrada: EntradaValidacionAccion): {
  ok: boolean;
  errores: string[];
} {
  const errores: string[] = [];

  const desc = (entrada.accion ?? "").trim();
  const resp = (entrada.responsable ?? "").trim();

  if (!desc) {
    errores.push("La descripción de la acción es obligatoria.");
  }

  if (!resp) {
    errores.push("Debe indicar la persona responsable de la acción.");
  } else if (entrada.responsablesAutorizados.length > 0) {
    const sinCambioLegacy =
      !entrada.esCreacion && mismoTextoNormalizado(resp, entrada.responsableAnterior);
    const esAutorizado = entrada.responsablesAutorizados.some((r) =>
      mismoTextoNormalizado(r, resp),
    );
    if (!sinCambioLegacy && !esAutorizado) {
      errores.push(
        "La persona responsable de la acción debe figurar entre los responsables autorizados del proyecto.",
      );
    }
  }

  const inicio = entrada.fechaInicio?.trim() || null;
  const prevista = entrada.fechaFinPrevista?.trim() || null;
  const finReal = entrada.fechaFinReal?.trim() || null;
  const baseProyecto = entrada.fechaBaseProyecto?.trim() || null;
  const materializado = entrada.fechaMaterializado?.trim() || null;

  if (inicio && !FECHA_ISO_RE.test(inicio)) {
    errores.push("La fecha de inicio debe tener formato AAAA-MM-DD.");
  }
  if (prevista && !FECHA_ISO_RE.test(prevista)) {
    errores.push("La fecha fin prevista debe tener formato AAAA-MM-DD.");
  }
  if (finReal && !FECHA_ISO_RE.test(finReal)) {
    errores.push("La fecha fin real debe tener formato AAAA-MM-DD.");
  }

  // Fact date (`fechaFinReal`) cannot be in the future (#255).
  if (finReal && FECHA_ISO_RE.test(finReal) && finReal > entrada.hoyIso) {
    errores.push("La fecha fin real no puede ser posterior a la fecha actual.");
  }

  // If `fechaInicio` is set: `fechaFinPrevista` is required, `fechaFinPrevista >= fechaInicio`,
  // and `fechaInicio >= MIN(fechaedicion)` (#90).
  if (inicio && FECHA_ISO_RE.test(inicio)) {
    if (!prevista) {
      errores.push("Si se indica la fecha de inicio, la fecha fin prevista es obligatoria.");
    } else if (FECHA_ISO_RE.test(prevista) && prevista < inicio) {
      errores.push(
        "La fecha fin prevista de la acción no puede ser anterior a la fecha de inicio.",
      );
    }

    if (baseProyecto && FECHA_ISO_RE.test(baseProyecto) && inicio < baseProyecto) {
      errores.push(
        "La fecha de inicio de la acción no puede ser anterior a la fecha de creación de la primera edición del proyecto.",
      );
    }

    // PC-only rule (`PCAccion.cls:541-560`): if risk has `fechaMaterializado`, `fechaInicio >= fechaMaterializado`.
    if (entrada.tipo === "contingencia" && materializado && FECHA_ISO_RE.test(materializado)) {
      const inicioModificado =
        entrada.esCreacion || inicio !== (entrada.fechaInicioAnterior ?? null);
      if (inicioModificado && inicio < materializado) {
        errores.push(
          `La fecha de inicio de la acción de contingencia no puede ser anterior a la fecha de materialización del riesgo (${materializado}).`,
        );
      }
    }
  }

  // If `fechaFinReal` is set: `fechaInicio` is required and `fechaFinReal >= fechaInicio`.
  if (finReal && FECHA_ISO_RE.test(finReal)) {
    if (!inicio) {
      errores.push("Si se indica la fecha fin real, la fecha de inicio es obligatoria.");
    } else if (FECHA_ISO_RE.test(inicio) && finReal < inicio) {
      errores.push("La fecha fin real no puede ser anterior a la fecha de inicio.");
    }
  }

  return { ok: errores.length === 0, errores };
}

export type PropuestaPriorizacion = {
  idRiesgo: number;
  priorizacion: number | null;
};

/**
 * Validates complete risk prioritization for an edition (`RiesgoPriorizacionService.cls`):
 * - Every active (non-retired) risk must receive a unique integer in `1..N`.
 * - Rejects empty, out-of-range, non-integer, missing, extraneous, or duplicate values.
 * - Returns only the risks whose priority changed (`GetChangedRiskIds`).
 */
export function validarPriorizacionEdicion(entrada: {
  riesgosActivosIds: readonly number[];
  propuestas: readonly PropuestaPriorizacion[];
  priorizacionesActuales: ReadonlyMap<number, number | null>;
}): {
  ok: boolean;
  error: string | null;
  cambios: { idRiesgo: number; priorizacion: number }[];
} {
  const total = entrada.riesgosActivosIds.length;
  if (total === 0) {
    if (entrada.propuestas.length > 0) {
      return {
        ok: false,
        error: "No hay riesgos activos que priorizar en esta edición.",
        cambios: [],
      };
    }
    return { ok: true, error: null, cambios: [] };
  }

  const activosSet = new Set(entrada.riesgosActivosIds);
  const mensajeRango = `Debe asignar a cada riesgo activo un número entero entre 1 y ${total}.`;
  const propuestasPorId = new Map<number, number | null>();

  for (const item of entrada.propuestas) {
    if (!activosSet.has(item.idRiesgo)) {
      return {
        ok: false,
        error: "Se ha incluido un riesgo que no está activo en esta edición.",
        cambios: [],
      };
    }
    if (propuestasPorId.has(item.idRiesgo)) {
      return {
        ok: false,
        error: "Se ha enviado más de una priorización para el mismo riesgo.",
        cambios: [],
      };
    }
    propuestasPorId.set(item.idRiesgo, item.priorizacion);
  }

  if (propuestasPorId.size !== total) {
    return { ok: false, error: mensajeRango, cambios: [] };
  }

  const vistos = new Set<number>();
  const cambios: { idRiesgo: number; priorizacion: number }[] = [];

  for (const idRiesgo of entrada.riesgosActivosIds) {
    const valor = propuestasPorId.get(idRiesgo);
    if (valor == null || !Number.isInteger(valor) || valor < 1 || valor > total) {
      return { ok: false, error: mensajeRango, cambios: [] };
    }
    if (vistos.has(valor)) {
      return {
        ok: false,
        error: `La priorización ${valor} está repetida; cada riesgo activo debe tener un número único entre 1 y ${total}.`,
        cambios: [],
      };
    }
    vistos.add(valor);

    const actual = entrada.priorizacionesActuales.get(idRiesgo) ?? null;
    if (actual !== valor) {
      cambios.push({ idRiesgo, priorizacion: valor });
    }
  }

  return { ok: true, error: null, cambios };
}
