/**
 * Pure domain logic for Phase 4 Slice 4A:
 * - Risk state precedence & derived fields (`Riesgo.cls:700-748, 917-949`, CAP-8 `GR-075`–`GR-082`)
 * - Acceptance & retirement transition validation and strict ISO calendar date checks
 * - Risk library (`tbbibliotecariesgos`) code generation & `R-PR-30` protection (`RiesgoBiblioteca.cls:138-159`, CAP-13 `GR-101`–`GR-104`)
 */

import type { AccionVisado } from "../shared/estados-riesgo.js";
import {
  CODIGO_BIBLIOTECA_RETIPIFICAR,
  calcularRequierePlanContingencia,
} from "../shared/riesgos-escritura.js";
import { calcularEstadoPlan, type FechasAccionResumen } from "./planes-logica.js";

export { CODIGO_BIBLIOTECA_RETIPIFICAR, calcularRequierePlanContingencia };

const FECHA_ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function normalizar(valor: string | null | undefined): string {
  return (valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Validates that a string is a real ISO calendar date `YYYY-MM-DD` (rejecting e.g. `2026-02-30`). */
export function esFechaIsoCalendarioValida(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const match = FECHA_ISO_RE.exec(iso.trim());
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Validates a strict ISO calendar date that cannot be in the future (`<= hoyIso`). */
export function validarFechaIsoNoFutura(
  iso: string | null | undefined,
  hoyIso: string,
  etiqueta = "La fecha",
): string | null {
  const limpia = iso?.trim() ?? "";
  if (!esFechaIsoCalendarioValida(limpia)) {
    return `${etiqueta} debe ser una fecha de calendario válida con formato AAAA-MM-DD.`;
  }
  if (limpia > hoyIso) {
    return `${etiqueta} no puede ser posterior a la fecha actual (${hoyIso}).`;
  }
  return null;
}

/** Whole calendar days difference `hastaIso - desdeIso` on UTC day boundaries. */
export function diferenciaDiasCalendario(desdeIso: string, hastaIso: string): number {
  const mDesde = FECHA_ISO_RE.exec(desdeIso.trim());
  const mHasta = FECHA_ISO_RE.exec(hastaIso.trim());
  if (!mDesde || !mHasta) return 0;
  const utcDesde = Date.UTC(Number(mDesde[1]), Number(mDesde[2]) - 1, Number(mDesde[3]));
  const utcHasta = Date.UTC(Number(mHasta[1]), Number(mHasta[2]) - 1, Number(mHasta[3]));
  return Math.round((utcHasta - utcDesde) / 86_400_000);
}

export type EstadoRiesgoCanonico =
  | "Aceptado"
  | "AceptadoSinVisar"
  | "AceptadoRechazado"
  | "Retirado"
  | "RetiradoSinVisar"
  | "RetiradoRechazado"
  | "Materializado"
  | "Incompleto"
  | "Cerrado"
  | "Activo"
  | "Planificado"
  | "Detectado";

export type EntradaEstadoRiesgo = {
  mitigacion?: string | null;
  estadoActual?: string | null;
  fechaMitigacionAceptar?: string | null;
  fechaJustificacionAceptacion?: string | null;
  fechaAprobacionAceptacion?: string | null;
  fechaRechazoAceptacion?: string | null;
  fechaRetirado?: string | null;
  fechaJustificacionRetiro?: string | null;
  fechaAprobacionRetiro?: string | null;
  fechaRechazoRetiro?: string | null;
  fechaMaterializado?: string | null;
  fechaCerrado?: string | null;
  fichaCompleta: boolean;
  /** Mitigation plans with their actions (for Cerrado / Activo / Planificado / Detectado derivation). */
  planesPm?: readonly { acciones: readonly FechasAccionResumen[] }[];
};

/** True when a risk currently carries an acceptance workflow state. */
export function estaEnEstadoAceptacion(entrada: {
  mitigacion?: string | null;
  estadoActual?: string | null;
  fechaMitigacionAceptar?: string | null;
  fechaJustificacionAceptacion?: string | null;
  fechaAprobacionAceptacion?: string | null;
  fechaRechazoAceptacion?: string | null;
}): boolean {
  const estadoNorm = normalizar(entrada.estadoActual);
  if (estadoNorm.startsWith("aceptado")) return true;
  if (normalizar(entrada.mitigacion) !== "aceptar") return false;
  return Boolean(
    entrada.fechaJustificacionAceptacion ||
      entrada.fechaMitigacionAceptar ||
      entrada.fechaAprobacionAceptacion ||
      entrada.fechaRechazoAceptacion,
  );
}

/** True when a risk currently carries a retirement workflow state. */
export function estaEnEstadoRetirada(entrada: {
  estadoActual?: string | null;
  fechaRetirado?: string | null;
  fechaJustificacionRetiro?: string | null;
  fechaAprobacionRetiro?: string | null;
  fechaRechazoRetiro?: string | null;
}): boolean {
  const estadoNorm = normalizar(entrada.estadoActual);
  if (estadoNorm.startsWith("retirado")) return true;
  return Boolean(
    entrada.fechaRetirado ||
      entrada.fechaJustificacionRetiro ||
      entrada.fechaAprobacionRetiro ||
      entrada.fechaRechazoRetiro,
  );
}

/**
 * Computes canonical risk state following `Riesgo.cls:700-748` precedence:
 * `Aceptacion > Retirada > Materializado > Incompleto > Cerrado/Activo/Planificado/Detectado`.
 */
export function calcularEstadoRiesgo(entrada: EntradaEstadoRiesgo): EstadoRiesgoCanonico {
  // 1. Acceptance takes highest precedence when mitigation is "Aceptar" and acceptance dates exist.
  const tieneAceptacion =
    normalizar(entrada.mitigacion) === "aceptar" &&
    Boolean(
      entrada.fechaJustificacionAceptacion ||
        entrada.fechaMitigacionAceptar ||
        entrada.fechaAprobacionAceptacion ||
        entrada.fechaRechazoAceptacion,
    );
  if (tieneAceptacion) {
    if (entrada.fechaAprobacionAceptacion) return "Aceptado";
    if (entrada.fechaRechazoAceptacion) return "AceptadoRechazado";
    return "AceptadoSinVisar";
  }

  // 2. Retirement
  const tieneRetirada = Boolean(
    entrada.fechaRetirado ||
      entrada.fechaJustificacionRetiro ||
      entrada.fechaAprobacionRetiro ||
      entrada.fechaRechazoRetiro,
  );
  if (tieneRetirada) {
    if (entrada.fechaAprobacionRetiro) return "Retirado";
    if (entrada.fechaRechazoRetiro) return "RetiradoRechazado";
    return "RetiradoSinVisar";
  }

  // 3. Materialized
  if (entrada.fechaMaterializado) {
    return "Materializado";
  }

  // 4. Incomplete risk sheet
  if (!entrada.fichaCompleta) {
    return "Incompleto";
  }

  // 5. Base lifecycle: Cerrado / Activo / Planificado / Detectado
  if (entrada.fechaCerrado) {
    return "Cerrado";
  }

  const planes = entrada.planesPm ?? [];
  if (planes.length > 0) {
    const estadosPlanes = planes.map((p) => calcularEstadoPlan(p.acciones));
    const conAcciones = estadosPlanes.filter((e) => e !== "SinAcciones");
    if (conAcciones.length > 0) {
      if (estadosPlanes.every((e) => e === "Finalizado") && conAcciones.length === planes.length) {
        return "Cerrado";
      }
      if (estadosPlanes.some((e) => e === "Activo")) {
        return "Activo";
      }
      if (estadosPlanes.some((e) => e === "Planificado")) {
        return "Planificado";
      }
    }
  }

  return "Detectado";
}

export type ResultadoValidacionTransicion =
  | { ok: true }
  | { ok: false; estadoHttp: 400 | 409; error: string };

/** Validates proposing or re-proposing risk acceptance (`GR-075`, `GR-076`, `GR-082`). */
export function validarPropuestaAceptacion(entrada: {
  estadoCalculado: EstadoRiesgoCanonico;
  fichaCompleta: boolean;
  justificacion: string;
  justificacionAnterior: string | null | undefined;
  fecha: string;
  hoyIso: string;
}): ResultadoValidacionTransicion {
  if (!entrada.fichaCompleta || entrada.estadoCalculado === "Incompleto") {
    return {
      ok: false,
      estadoHttp: 409,
      error: "No se puede proponer la aceptación de un riesgo con la ficha incompleta.",
    };
  }
  if (
    entrada.estadoCalculado === "Retirado" ||
    entrada.estadoCalculado === "RetiradoSinVisar" ||
    entrada.estadoCalculado === "RetiradoRechazado"
  ) {
    return {
      ok: false,
      estadoHttp: 409,
      error:
        "No se puede proponer la aceptación de un riesgo que está en proceso de retirada o retirado.",
    };
  }
  if (entrada.estadoCalculado === "Materializado") {
    return {
      ok: false,
      estadoHttp: 409,
      error: "No se puede proponer la aceptación de un riesgo que ya está materializado.",
    };
  }
  if (entrada.estadoCalculado === "Aceptado") {
    return {
      ok: false,
      estadoHttp: 409,
      error: "La aceptación de este riesgo ya ha sido aprobada por Calidad.",
    };
  }

  const justificacion = entrada.justificacion.trim();
  if (!justificacion) {
    return {
      ok: false,
      estadoHttp: 400,
      error: "La justificación de aceptación del riesgo es obligatoria.",
    };
  }

  if (
    entrada.estadoCalculado === "AceptadoRechazado" &&
    normalizar(justificacion) === normalizar(entrada.justificacionAnterior)
  ) {
    return {
      ok: false,
      estadoHttp: 400,
      error:
        "Tras un rechazo de Calidad, debe aportar una justificación de aceptación distinta de la anterior.",
    };
  }

  const errorFecha = validarFechaIsoNoFutura(
    entrada.fecha,
    entrada.hoyIso,
    "La fecha de solicitud de aceptación",
  );
  if (errorFecha) {
    return { ok: false, estadoHttp: 400, error: errorFecha };
  }

  return { ok: true };
}

/** Validates cancelling risk acceptance and switching mitigation strategy (`GR-075`, `GR-082`). */
export function validarCancelacionAceptacion(entrada: {
  enEstadoAceptacion: boolean;
  nuevaMitigacion: string;
}): ResultadoValidacionTransicion {
  if (!entrada.enEstadoAceptacion) {
    return {
      ok: false,
      estadoHttp: 409,
      error: "El riesgo no se encuentra actualmente en estado de aceptación.",
    };
  }
  const nueva = entrada.nuevaMitigacion.trim();
  if (!nueva || normalizar(nueva) === "aceptar") {
    return {
      ok: false,
      estadoHttp: 400,
      error: "Debe indicar una nueva estrategia de mitigación distinta de «Aceptar».",
    };
  }
  return { ok: true };
}

/** Validates Calidad approval/rejection/undo on risk acceptance (`GR-076`, `GR-080`, `GR-081`). */
export function validarVisadoAceptacion(entrada: {
  estadoCalculado: EstadoRiesgoCanonico;
  accion: AccionVisado;
  fecha: string;
  hoyIso: string;
}): ResultadoValidacionTransicion {
  const errorFecha = validarFechaIsoNoFutura(entrada.fecha, entrada.hoyIso, "La fecha de visado");
  if (errorFecha) {
    return { ok: false, estadoHttp: 400, error: errorFecha };
  }

  if (entrada.accion === "aprobar" || entrada.accion === "rechazar") {
    if (entrada.estadoCalculado !== "AceptadoSinVisar") {
      return {
        ok: false,
        estadoHttp: 409,
        error:
          "Solo se puede aprobar o rechazar la aceptación de un riesgo que esté pendiente de visado (AceptadoSinVisar).",
      };
    }
    return { ok: true };
  }

  if (entrada.accion === "quitar-aprobacion") {
    if (entrada.estadoCalculado !== "Aceptado") {
      return {
        ok: false,
        estadoHttp: 409,
        error: "Solo se puede retirar la aprobación de un riesgo con aceptación aprobada.",
      };
    }
    return { ok: true };
  }

  if (entrada.estadoCalculado !== "AceptadoRechazado") {
    return {
      ok: false,
      estadoHttp: 409,
      error: "Solo se puede retirar el rechazo de un riesgo con aceptación rechazada.",
    };
  }
  return { ok: true };
}

/** Validates proposing risk retirement (`GR-077`). */
export function validarPropuestaRetirada(entrada: {
  enEstadoAceptacion: boolean;
  estadoCalculado: EstadoRiesgoCanonico;
  fechaRetirado: string;
  fechaEdicion: string | null | undefined;
  justificacion: string;
  hoyIso: string;
}): ResultadoValidacionTransicion {
  if (entrada.enEstadoAceptacion) {
    return {
      ok: false,
      estadoHttp: 409,
      error:
        "No se puede proponer la retirada de un riesgo que se encuentra en estado de aceptación.",
    };
  }
  if (entrada.estadoCalculado === "Retirado") {
    return {
      ok: false,
      estadoHttp: 409,
      error: "La retirada de este riesgo ya ha sido aprobada por Calidad.",
    };
  }

  const justificacion = entrada.justificacion.trim();
  if (!justificacion) {
    return {
      ok: false,
      estadoHttp: 400,
      error: "La justificación de retirada del riesgo es obligatoria.",
    };
  }

  const errorFecha = validarFechaIsoNoFutura(
    entrada.fechaRetirado,
    entrada.hoyIso,
    "La fecha de retirada",
  );
  if (errorFecha) {
    return { ok: false, estadoHttp: 400, error: errorFecha };
  }

  const fechaEd = entrada.fechaEdicion?.trim();
  if (fechaEd && esFechaIsoCalendarioValida(fechaEd) && entrada.fechaRetirado.trim() < fechaEd) {
    return {
      ok: false,
      estadoHttp: 400,
      error: `La fecha de retirada no puede ser anterior a la fecha de la edición activa (${fechaEd}).`,
    };
  }

  return { ok: true };
}

/** Validates cancelling risk retirement / re-enabling risk (`GR-078`). */
export function validarCancelacionRetirada(entrada: {
  enEstadoRetirada: boolean;
}): ResultadoValidacionTransicion {
  if (!entrada.enEstadoRetirada) {
    return {
      ok: false,
      estadoHttp: 409,
      error: "El riesgo no se encuentra actualmente en estado de retirada.",
    };
  }
  return { ok: true };
}

/** Validates Calidad approval/rejection/undo on risk retirement (`GR-079`, `GR-080`, `GR-081`). */
export function validarVisadoRetirada(entrada: {
  estadoCalculado: EstadoRiesgoCanonico;
  accion: AccionVisado;
  fecha: string;
  hoyIso: string;
}): ResultadoValidacionTransicion {
  const errorFecha = validarFechaIsoNoFutura(entrada.fecha, entrada.hoyIso, "La fecha de visado");
  if (errorFecha) {
    return { ok: false, estadoHttp: 400, error: errorFecha };
  }

  if (entrada.accion === "aprobar" || entrada.accion === "rechazar") {
    if (entrada.estadoCalculado !== "RetiradoSinVisar") {
      return {
        ok: false,
        estadoHttp: 409,
        error:
          "Solo se puede aprobar o rechazar la retirada de un riesgo que esté pendiente de visado (RetiradoSinVisar).",
      };
    }
    return { ok: true };
  }

  if (entrada.accion === "quitar-aprobacion") {
    if (entrada.estadoCalculado !== "Retirado") {
      return {
        ok: false,
        estadoHttp: 409,
        error: "Solo se puede retirar la aprobación de un riesgo cuya retirada ya está aprobada.",
      };
    }
    return { ok: true };
  }

  if (entrada.estadoCalculado !== "RetiradoRechazado") {
    return {
      ok: false,
      estadoHttp: 409,
      error: "Solo se puede retirar el rechazo de un riesgo cuya retirada fue rechazada.",
    };
  }
  return { ok: true };
}

/** Checks whether a library code is the reserved `R-PR-30` retipification placeholder (`GR-101`, `GR-103`). */
export function esCodigoBibliotecaReservado(codigo: string | null | undefined): boolean {
  return (codigo ?? "").trim().toUpperCase() === CODIGO_BIBLIOTECA_RETIPIFICAR;
}

/**
 * Generates the next sequential risk library code matching `RiesgoBiblioteca.cls:138-159`:
 * `codigo = "R-PR-" + padStart(maxNumericSuffix + 1, 2, "0")`, skipping reserved `R-PR-30`.
 */
export function siguienteCodigoBiblioteca(
  codigosExistentes: readonly (string | null | undefined)[],
): string {
  let maxSufijo = 0;
  for (const raw of codigosExistentes) {
    const limpio = raw?.trim();
    if (!limpio) continue;
    const match = /^R-PR-(\d+)$/i.exec(limpio);
    if (match?.[1]) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > maxSufijo) {
        maxSufijo = n;
      }
    }
  }
  let siguiente = maxSufijo + 1;
  if (siguiente === 30) siguiente = 31;
  return `R-PR-${String(siguiente).padStart(2, "0")}`;
}
