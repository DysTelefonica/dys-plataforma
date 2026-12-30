/**
 * Pure domain logic for Phase 4 Slice 4B (`CAP-9`: `GR-083`–`GR-086`):
 * - Risk materialization alternation invariant (`RiesgoMaterializacion.cls:449-473`)
 * - Materialize, edit current materialization, and un-materialize validations
 * - Unified Calidad NC decision modal initial row selection (`MatDecision_ResolverIDInicial`)
 *   and decision transition validation (`RiesgoMaterializacion.cls:639-845`)
 */

import type { EstadoDecisionNc, GuardarDecisionNcBody } from "../shared/materializaciones.js";
import {
  type ResultadoValidacionTransicion,
  validarFechaIsoNoFutura,
} from "./estados-riesgo-logica.js";
import { esSi } from "./publicabilidad.js";

export type FilaMaterializacionLogica = {
  id: number | null;
  fecha: string | null;
  esMaterializacion: boolean;
  idNc?: number | null;
  paraNc?: string | null;
  fechaDecision?: string | null;
};

function compararCronologicoAsc(
  a: Pick<FilaMaterializacionLogica, "fecha" | "id">,
  b: Pick<FilaMaterializacionLogica, "fecha" | "id">,
): number {
  const fa = a.fecha ?? "0000-00-00";
  const fb = b.fecha ?? "0000-00-00";
  if (fa !== fb) return fa.localeCompare(fb);
  return (a.id ?? 0) - (b.id ?? 0);
}

function compararCronologicoDesc(
  a: Pick<FilaMaterializacionLogica, "fecha" | "id">,
  b: Pick<FilaMaterializacionLogica, "fecha" | "id">,
): number {
  return compararCronologicoAsc(b, a);
}

/** Normalizes legacy `paranc` column values into `"Sí"`, `"No"`, or `null`. */
export function normalizarParaNc(valor: string | null | undefined): "Sí" | "No" | null {
  const limpio = (valor ?? "").trim();
  if (!limpio) return null;
  if (esSi(limpio)) return "Sí";
  if (limpio.toLowerCase() === "no") return "No";
  return null;
}

/** Classifies a persisted materialization row's Calidad NC decision state. */
export function clasificarDecisionNc(entrada: {
  paraNc: string | null | undefined;
  idNc: number | null | undefined;
  fechaDecision: string | null | undefined;
}): EstadoDecisionNc {
  const paraNc = normalizarParaNc(entrada.paraNc);
  if (paraNc === "Sí" || entrada.idNc != null) return "vinculada";
  if (paraNc === "No") return "no-nc";
  return "pendiente";
}

/**
 * Legacy undecided check (`MatDecision_ResolverIDInicial`):
 * a persisted `'Sí'` row is undecided when `fechadecison IS NULL OR paranc IS NULL/''`.
 */
export function estaPendienteDecisionNc(entrada: {
  paraNc: string | null | undefined;
  fechaDecision: string | null | undefined;
}): boolean {
  return entrada.fechaDecision == null || (entrada.paraNc ?? "").trim() === "";
}

/**
 * Resolves the initial preselected materialization ID (`MatDecision_ResolverIDInicial`):
 * 1. Considers ONLY persisted rows (`id != null && id > 0`) with `esMaterializacion = true`
 *    (excluding synthetic fallback rows with `id == null` and re-enablement `'No'` rows).
 * 2. If `idMatSolicitado` matches a valid persisted `'Sí'` row, returns it.
 * 3. Else returns the first persisted `'Sí'` row (chronologically) that is not yet decided.
 * 4. Else returns the first persisted `'Sí'` row (chronologically), or `null` if none exist.
 */
export function resolverIdInicialDecision(
  filas: readonly FilaMaterializacionLogica[],
  idMatSolicitado?: number | null,
): number | null {
  const persistidasSi = filas
    .filter(
      (f): f is FilaMaterializacionLogica & { id: number } =>
        f.id != null && Number.isInteger(f.id) && f.id > 0 && f.esMaterializacion,
    )
    .sort(compararCronologicoAsc);

  if (persistidasSi.length === 0) return null;

  if (idMatSolicitado != null && persistidasSi.some((f) => f.id === idMatSolicitado)) {
    return idMatSolicitado;
  }

  const primeraPendiente = persistidasSi.find((f) =>
    estaPendienteDecisionNc({ paraNc: f.paraNc, fechaDecision: f.fechaDecision }),
  );
  if (primeraPendiente) return primeraPendiente.id;

  return persistidasSi[0]?.id ?? null;
}

/**
 * Returns the latest persisted `esmaterializacion = 'Sí'` row (`ORDER BY fecha DESC, id DESC LIMIT 1`),
 * which is the only row eligible for `GR-085` edit-current-materialization.
 */
export function encontrarUltimaMaterializacionVigente<T extends FilaMaterializacionLogica>(
  filas: readonly T[],
): (T & { id: number }) | null {
  const persistidasSi = filas
    .filter(
      (f): f is T & { id: number } =>
        f.id != null && Number.isInteger(f.id) && f.id > 0 && f.esMaterializacion,
    )
    .sort(compararCronologicoDesc);
  return persistidasSi[0] ?? null;
}

/**
 * Verifies the legacy alternation invariant (`RiesgoMaterializacion.cls:449-473`) for an
 * existing sequence ordered chronologically:
 * - First row must have `esMaterializacion = true` (`'Sí'`).
 * - Subsequent rows must strictly alternate `'Sí'` / `'No'`.
 */
export function esSecuenciaAlternanteValida(
  filas: readonly Pick<FilaMaterializacionLogica, "fecha" | "id" | "esMaterializacion">[],
): boolean {
  const ordenadas = [...filas].sort(compararCronologicoAsc);
  for (let i = 0; i < ordenadas.length; i += 1) {
    const esperado = i % 2 === 0;
    if (ordenadas[i]?.esMaterializacion !== esperado) return false;
  }
  return true;
}

/**
 * Checks whether appending a new event (`esNuevaMaterializacion = true` for `'Sí'`, `false` for `'No'`)
 * preserves the alternation invariant relative to the latest existing row.
 */
export function verificarAlternanciaNuevaFila(
  filasExistentes: readonly Pick<FilaMaterializacionLogica, "fecha" | "id" | "esMaterializacion">[],
  esNuevaMaterializacion: boolean,
): boolean {
  if (filasExistentes.length === 0) {
    return esNuevaMaterializacion === true;
  }
  const ordenadasDesc = [...filasExistentes].sort(compararCronologicoDesc);
  const ultima = ordenadasDesc[0];
  if (!ultima) return esNuevaMaterializacion === true;
  return ultima.esMaterializacion !== esNuevaMaterializacion;
}

/** Validates optional contingency plan selection against the risk's own PCs (`GR-084`). */
export function validarPlanContingenciaDeRiesgo(
  idPlanContingencia: number | null | undefined,
  planesContingenciaValidosIds: readonly number[],
): ResultadoValidacionTransicion {
  if (idPlanContingencia == null) return { ok: true };
  if (!planesContingenciaValidosIds.includes(idPlanContingencia)) {
    return {
      ok: false,
      estadoHttp: 400,
      error: "El plan de contingencia seleccionado no pertenece a este riesgo.",
    };
  }
  return { ok: true };
}

/** Auto-preselects the single contingency plan when a risk has exactly one PC (`GR-084`). */
export function planContingenciaPreseleccionado(planesPcIds: readonly number[]): number | null {
  return planesPcIds.length === 1 ? (planesPcIds[0] ?? null) : null;
}

/** Validates materializing a risk (`GR-083`, `GR-084`). */
export function validarMaterializacionRiesgo(entrada: {
  enEstadoAceptacion: boolean;
  enEstadoRetirada: boolean;
  esMaterializado: boolean;
  filasExistentes: readonly Pick<FilaMaterializacionLogica, "fecha" | "id" | "esMaterializacion">[];
  fecha: string;
  hoyIso: string;
  idPlanContingencia: number | null | undefined;
  planesContingenciaValidosIds: readonly number[];
}): ResultadoValidacionTransicion {
  if (entrada.enEstadoAceptacion) {
    return {
      ok: false,
      estadoHttp: 409,
      error: "No se puede materializar un riesgo que está en estado de aceptación.",
    };
  }
  if (entrada.enEstadoRetirada) {
    return {
      ok: false,
      estadoHttp: 409,
      error: "No se puede materializar un riesgo que está en proceso de retirada o retirado.",
    };
  }
  if (entrada.esMaterializado) {
    return {
      ok: false,
      estadoHttp: 409,
      error: "El riesgo ya se encuentra en estado Materializado.",
    };
  }
  if (!verificarAlternanciaNuevaFila(entrada.filasExistentes, true)) {
    return {
      ok: false,
      estadoHttp: 409,
      error:
        "No se puede registrar una nueva materialización consecutiva sin volver a habilitar previamente el riesgo.",
    };
  }

  const errorFecha = validarFechaIsoNoFutura(
    entrada.fecha,
    entrada.hoyIso,
    "La fecha de materialización",
  );
  if (errorFecha) {
    return { ok: false, estadoHttp: 400, error: errorFecha };
  }

  return validarPlanContingenciaDeRiesgo(
    entrada.idPlanContingencia,
    entrada.planesContingenciaValidosIds,
  );
}

/** Validates editing the current (latest `'Sí'`) materialization row (`GR-085`). */
export function validarEdicionMaterializacionVigente(entrada: {
  filasExistentes: readonly FilaMaterializacionLogica[];
  idMatObjetivo: number;
  fecha: string;
  hoyIso: string;
  idPlanContingencia: number | null | undefined;
  planesContingenciaValidosIds: readonly number[];
}): ResultadoValidacionTransicion {
  const ultima = encontrarUltimaMaterializacionVigente(entrada.filasExistentes);
  if (!ultima) {
    return {
      ok: false,
      estadoHttp: 409,
      error: "Este riesgo no tiene ninguna materialización registrada que se pueda editar.",
    };
  }
  if (ultima.id !== entrada.idMatObjetivo) {
    return {
      ok: false,
      estadoHttp: 409,
      error: "Solo se puede editar la materialización vigente (más reciente) del riesgo.",
    };
  }

  const errorFecha = validarFechaIsoNoFutura(
    entrada.fecha,
    entrada.hoyIso,
    "La fecha de materialización",
  );
  if (errorFecha) {
    return { ok: false, estadoHttp: 400, error: errorFecha };
  }

  return validarPlanContingenciaDeRiesgo(
    entrada.idPlanContingencia,
    entrada.planesContingenciaValidosIds,
  );
}

/** Validates un-materializing / re-enabling a materialized risk (`GR-085`). */
export function validarQuitarMaterializacion(entrada: {
  esMaterializado: boolean;
  filasExistentes: readonly Pick<FilaMaterializacionLogica, "fecha" | "id" | "esMaterializacion">[];
}): ResultadoValidacionTransicion {
  if (!entrada.esMaterializado) {
    return {
      ok: false,
      estadoHttp: 409,
      error: "El riesgo no se encuentra actualmente en estado Materializado.",
    };
  }
  if (
    entrada.filasExistentes.length > 0 &&
    !verificarAlternanciaNuevaFila(entrada.filasExistentes, false)
  ) {
    return {
      ok: false,
      estadoHttp: 409,
      error:
        "El último evento del historial ya corresponde a una habilitación; no se puede repetir sin una materialización previa.",
    };
  }
  return { ok: true };
}

/** Validates Calidad's NC decision transition on a persisted `'Sí'` materialization row (`GR-086`). */
export function validarDecisionNc(entrada: {
  filaObjetivo: Pick<FilaMaterializacionLogica, "id" | "esMaterializacion"> | null | undefined;
  body: GuardarDecisionNcBody;
  ncExiste: boolean;
}): { ok: true } | { ok: false; estadoHttp: 400 | 404; error: string } {
  if (!entrada.filaObjetivo || entrada.filaObjetivo.id == null) {
    return {
      ok: false,
      estadoHttp: 404,
      error: "No se ha encontrado la materialización solicitada para este riesgo.",
    };
  }
  if (!entrada.filaObjetivo.esMaterializacion) {
    return {
      ok: false,
      estadoHttp: 400,
      error:
        "Solo se puede registrar una decisión de no conformidad sobre registros de materialización («Sí»).",
    };
  }
  if (entrada.body.accion === "vincular-nc" && !entrada.ncExiste) {
    return {
      ok: false,
      estadoHttp: 400,
      error: "La no conformidad seleccionada no existe o ha sido eliminada.",
    };
  }
  return { ok: true };
}
