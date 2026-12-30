/** Pure domain logic for Phase 2B (CAP-6): edition metadata, E04-7 last-publication toggle, reopen and delete. */

import type { Me } from "../shared/me.js";

export type RolEdicion = Me["rol"];

export const ULTIMA_MARCA_SOLO_TECNICO =
  "Solo el técnico puede cambiar si es la última publicación. Calidad puede rechazar la propuesta de publicación indicando que no es la última.";

export const ULTIMA_MARCA_NO_ACTIVA =
  "La edición no está activa: ya no se puede cambiar si es la última publicación.";

export const ULTIMA_MARCA_PROPUESTA =
  "La edición está propuesta para publicación: para cambiar si es la última publicación, quite antes la propuesta (o que Calidad la rechace).";

export const SOLO_CALIDAD_REABRIR =
  "Solo los perfiles de Calidad y Administrador pueden reabrir una edición publicada.";

export const SOLO_CALIDAD_ELIMINAR_EDICION =
  "Solo los perfiles de Calidad y Administrador pueden eliminar una edición.";

export const ERROR_EDICION_NO_ACTIVA_EDITAR =
  "Solo se pueden modificar los datos de la edición activa sin publicar.";

export const ERROR_PRIMERA_EDICION =
  "Es la primera edición y una gestión de riesgos al menos ha de tener una. Si lo desea, debe eliminar la gestión de riesgos completa.";

export const ERROR_SOLO_ULTIMA_SIN_PUBLICAR =
  "Solo se puede eliminar la última edición sin publicar.";

export const ERROR_NO_PUBLICADA_REABRIR =
  "La edición no aparece como publicada; no se puede reabrir.";

export const ERROR_NO_ULTIMA_REABRIR =
  "Solo se puede reabrir la última edición del proyecto cuando no existe una edición posterior.";

export const SOLO_VER_COMO_EDICION =
  "En modo «Ver como» solo se permite consultar; no puede modificar datos.";

export const SIN_AUTORIZACION_PROYECTO =
  "El perfil de su usuario no tiene autorización para modificar esta gestión de riesgo.";

export type ResultadoDecision =
  | { permitido: true }
  | { permitido: false; codigo: 403 | 409; motivo: string };

/** Encodes the boolean flag for PostgreSQL `tbproyectosediciones.propuestaesultimaedicion` (-1 / 0). */
export function valorPropuestaUltimaEdicionSql(esUltima: boolean): -1 | 0 {
  return esUltima ? -1 : 0;
}

/**
 * Evaluates E04-7 (`4608419`, `modPublicacionCalidadUltimaEdicion.bas:111-165`):
 * ONLY an authorized Technician may toggle `propuestaesultimaedicion`, and ONLY while
 * the edition is active (latest & unpublished) and NOT proposed for publication.
 */
export function evaluarEdicionMarcaUltimaPublicacion(entrada: {
  rol: RolEdicion;
  verComo: boolean;
  permitidoEnProyecto: boolean;
  esActiva: boolean;
  hayPropuesta: boolean;
}): ResultadoDecision {
  if (entrada.verComo) {
    return { permitido: false, codigo: 403, motivo: SOLO_VER_COMO_EDICION };
  }
  if (entrada.rol !== "tecnico") {
    return { permitido: false, codigo: 403, motivo: ULTIMA_MARCA_SOLO_TECNICO };
  }
  if (!entrada.permitidoEnProyecto) {
    return { permitido: false, codigo: 403, motivo: SIN_AUTORIZACION_PROYECTO };
  }
  if (!entrada.esActiva) {
    return { permitido: false, codigo: 409, motivo: ULTIMA_MARCA_NO_ACTIVA };
  }
  if (entrada.hayPropuesta) {
    return { permitido: false, codigo: 409, motivo: ULTIMA_MARCA_PROPUESTA };
  }
  return { permitido: true };
}

/**
 * Validates edition metadata updates (`Edicion.cls:2954-3020`, `3152-3199`).
 */
export function validarMetadatosEdicion(entrada: {
  esActiva: boolean;
  elaborado: string | null | undefined;
  revisado: string | null | undefined;
  aprobado: string | null | undefined;
  fechaMaxProximaPublicacion?: string | null | undefined;
}): { ok: boolean; codigo: 400 | 409 | null; errores: string[] } {
  if (!entrada.esActiva) {
    return { ok: false, codigo: 409, errores: [ERROR_EDICION_NO_ACTIVA_EDITAR] };
  }

  const errores: string[] = [];
  const elaborado = entrada.elaborado?.trim() ?? "";
  const revisado = entrada.revisado?.trim() ?? "";
  const aprobado = entrada.aprobado?.trim() ?? "";

  if (!elaborado) errores.push("La persona que elabora es obligatoria.");
  if (!revisado) errores.push("La persona que revisa es obligatoria.");
  if (!aprobado) errores.push("La persona que aprueba es obligatoria.");

  if (elaborado && revisado && elaborado.toLowerCase() === revisado.toLowerCase()) {
    errores.push("La persona que elabora no puede ser la misma que revisa.");
  }

  if (
    entrada.fechaMaxProximaPublicacion !== undefined &&
    entrada.fechaMaxProximaPublicacion !== null &&
    entrada.fechaMaxProximaPublicacion.trim() !== ""
  ) {
    const fecha = entrada.fechaMaxProximaPublicacion.trim();
    if (!esFechaIsoValida(fecha)) {
      errores.push("La fecha máxima de próxima publicación no es válida.");
    }
  }

  return {
    ok: errores.length === 0,
    codigo: errores.length === 0 ? null : 400,
    errores,
  };
}

/**
 * Evaluates GR-062 reopen eligibility (`Proyecto.cls:1514-1567`, `Edicion.cls:4059-4120`):
 * Calidad/Admin only, edition must be published and must be the latest edition of the project.
 */
export function evaluarReaperturaEdicion(entrada: {
  rol: RolEdicion;
  verComo: boolean;
  esPublicada: boolean;
  esUltimaEdicion: boolean;
}): ResultadoDecision {
  if (entrada.verComo) {
    return { permitido: false, codigo: 403, motivo: SOLO_VER_COMO_EDICION };
  }
  if (entrada.rol === "tecnico") {
    return { permitido: false, codigo: 403, motivo: SOLO_CALIDAD_REABRIR };
  }
  if (!entrada.esPublicada) {
    return { permitido: false, codigo: 409, motivo: ERROR_NO_PUBLICADA_REABRIR };
  }
  if (!entrada.esUltimaEdicion) {
    return { permitido: false, codigo: 409, motivo: ERROR_NO_ULTIMA_REABRIR };
  }
  return { permitido: true };
}

/**
 * Evaluates GR-063 delete eligibility (`GestionRiesgosEdicionDeleteDecisionService.cls:18-48`, `Edicion.cls:3927-3973`):
 * Calidad/Admin only, edition must be active (latest & unpublished) and NOT the first edition.
 */
export function evaluarEliminacionEdicion(entrada: {
  rol: RolEdicion;
  verComo: boolean;
  esActiva: boolean;
  esPrimeraEdicion: boolean;
}): ResultadoDecision {
  if (entrada.verComo) {
    return { permitido: false, codigo: 403, motivo: SOLO_VER_COMO_EDICION };
  }
  if (entrada.rol === "tecnico") {
    return { permitido: false, codigo: 403, motivo: SOLO_CALIDAD_ELIMINAR_EDICION };
  }
  if (entrada.esPrimeraEdicion) {
    return { permitido: false, codigo: 409, motivo: ERROR_PRIMERA_EDICION };
  }
  if (!entrada.esActiva) {
    return { permitido: false, codigo: 409, motivo: ERROR_SOLO_ULTIMA_SIN_PUBLICAR };
  }
  return { permitido: true };
}

function esFechaIsoValida(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === mo && dt.getUTCDate() === d;
}

function sumarDiasIso(iso: string, dias: number): string {
  const [y = 2026, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}

function sumarMesesIso(iso: string, meses: number): string {
  const [y = 2026, m = 1, d = 1] = iso.split("-").map(Number);
  const targetMonth = m - 1 + meses;
  const candidate = new Date(Date.UTC(y, targetMonth, d));
  // Clamp end-of-month rollover (e.g. Jan 31 + 1m -> Feb 28/29), matching VBA DateAdd("m", ...).
  const expectedMonth = ((targetMonth % 12) + 12) % 12;
  if (candidate.getUTCMonth() !== expectedMonth) {
    return new Date(Date.UTC(y, targetMonth + 1, 0)).toISOString().slice(0, 10);
  }
  return candidate.toISOString().slice(0, 10);
}

/**
 * Recomputes `FechaMaxProximaPublicacion` after reopening or deleting an edition
 * (`Funciones Generales.bas:9435-9475`).
 */
export function calcularFechaMaxProximaPublicacion(entrada: {
  fechaRegistroInicialIso: string | null;
  fechaUltimaPublicacionAnteriorIso: string | null;
  fechaPrevistaCierreIso: string | null;
  fechaUltimoCambioIso: string | null;
  hoyIso: string;
  mesesEntreEdiciones?: number;
}): string {
  const meses = entrada.mesesEntreEdiciones ?? 6;
  const {
    fechaRegistroInicialIso,
    fechaUltimaPublicacionAnteriorIso,
    fechaPrevistaCierreIso,
    fechaUltimoCambioIso,
    hoyIso,
  } = entrada;

  if (!fechaUltimaPublicacionAnteriorIso || !esFechaIsoValida(fechaUltimaPublicacionAnteriorIso)) {
    const base =
      fechaRegistroInicialIso && esFechaIsoValida(fechaRegistroInicialIso)
        ? sumarDiasIso(fechaRegistroInicialIso, 7)
        : sumarDiasIso(hoyIso, 7);
    const desdeHoy = sumarDiasIso(hoyIso, 7);
    if (base >= desdeHoy) return base;
    return desdeHoy;
  }

  const candidatas: string[] = [sumarMesesIso(fechaUltimaPublicacionAnteriorIso, meses)];
  if (fechaPrevistaCierreIso && esFechaIsoValida(fechaPrevistaCierreIso)) {
    candidatas.push(sumarDiasIso(fechaPrevistaCierreIso, 15));
  }
  if (fechaUltimoCambioIso && esFechaIsoValida(fechaUltimoCambioIso)) {
    candidatas.push(sumarDiasIso(fechaUltimoCambioIso, 7));
  }
  candidatas.sort();
  return candidatas[0] ?? sumarMesesIso(fechaUltimaPublicacionAnteriorIso, meses);
}
