/** Pure domain logic for risk tree publicability (2026-11-02 rule), ordering, search escaping, and authorization. */

/** Escapes PostgreSQL LIKE/ILIKE wildcards (`\`, `%`, `_`) for use with `ESCAPE '\'`. */
export function escaparLike(valor: string): string {
  return valor.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const dos = (n: number) => String(n).padStart(2, "0");

/** Formats a Date or ISO-like string to `YYYY-MM-DD`, or null when empty. */
export function fechaIso(valor: Date | string | null | undefined): string | null {
  if (valor == null) return null;
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return null;
    // PostgreSQL `timestamp without time zone` and `date` are parsed by `pg` as local calendar dates.
    return `${valor.getFullYear()}-${dos(valor.getMonth() + 1)}-${dos(valor.getDate())}`;
  }
  const limpio = valor.trim();
  if (!limpio) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(limpio);
  if (match?.[1]) return match[1];
  const d = new Date(limpio);
  return Number.isNaN(d.getTime())
    ? limpio
    : `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

/** Formats a Date or string to `YYYY-MM-DD HH:MM`, or null when empty. */
export function fechaHoraIso(valor: Date | string | null | undefined): string | null {
  if (valor == null) return null;
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return null;
    return `${valor.getFullYear()}-${dos(valor.getMonth() + 1)}-${dos(valor.getDate())} ${dos(valor.getHours())}:${dos(valor.getMinutes())}`;
  }
  const limpio = valor.trim();
  if (!limpio) return null;
  return limpio.length >= 16 ? limpio.slice(0, 16).replace("T", " ") : limpio;
}

function normalizar(valor: string | null | undefined): string {
  return (valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Recognizes legacy affirmative flags ("Sí", "Si", "S"). */
export function esSi(valor: string | null | undefined): boolean {
  const n = normalizar(valor);
  return n === "si" || n === "s";
}

/** True when a risk is retired by date or state label. */
export function esRiesgoRetirado(riesgo: {
  estado?: string | null;
  fecharetirado?: Date | string | null;
}): boolean {
  if (riesgo.fecharetirado != null) return true;
  return normalizar(riesgo.estado).startsWith("retirado");
}

/** True when a risk state is "Aceptado". */
export function esRiesgoAceptado(estado: string | null | undefined): boolean {
  return normalizar(estado) === "aceptado";
}

export type EntradaPublicabilidadEdicion = {
  publicada: boolean;
  enUte: boolean;
  tieneEvidenciaUte: boolean;
  tieneSuministradores: boolean;
  tieneEvidenciaSuministrador: boolean;
};

/**
 * 2026-11-02 edition publicability rule:
 * - Published edition is NEVER incomplete.
 * - Active edition is incomplete ONLY on edition-level checks (never cascaded from child risks).
 */
export function evaluarPublicabilidadEdicion(entrada: EntradaPublicabilidadEdicion): {
  incompleto: boolean;
  motivos: string[];
} {
  if (entrada.publicada) return { incompleto: false, motivos: [] };
  const motivos: string[] = [];
  if (entrada.enUte && !entrada.tieneEvidenciaUte) {
    motivos.push("El proyecto está en UTE y falta un anexo marcado como evidencia UTE.");
  }
  if (entrada.tieneSuministradores && !entrada.tieneEvidenciaSuministrador) {
    motivos.push(
      "La edición incluye suministradores y falta un anexo marcado como evidencia de suministrador.",
    );
  }
  return { incompleto: motivos.length > 0, motivos };
}

export type EntradaPublicabilidadRiesgo = {
  publicada: boolean;
  retirado: boolean;
  hayErrorEnRiesgo: boolean;
  impactoGlobal: string | null;
  valoracion: string | null;
};

/**
 * 2026-11-02 risk publicability rule:
 * - Published edition or retired risk is NEVER incomplete.
 * - Active non-retired risk is incomplete iff `hayerrorenriesgo === "Sí"` or missing `impactoglobal` / `valoracion`.
 */
export function evaluarPublicabilidadRiesgo(entrada: EntradaPublicabilidadRiesgo): {
  incompleto: boolean;
  motivo: string | null;
} {
  if (entrada.publicada || entrada.retirado) return { incompleto: false, motivo: null };
  if (entrada.hayErrorEnRiesgo) {
    return {
      incompleto: true,
      motivo: "El riesgo presenta errores pendientes de corrección para publicar la edición.",
    };
  }
  if (!entrada.impactoGlobal?.trim() || !entrada.valoracion?.trim()) {
    return {
      incompleto: true,
      motivo:
        "Faltan campos obligatorios de valoración (impacto global o valoración) para publicar la edición.",
    };
  }
  return { incompleto: false, motivo: null };
}

export type EntradaPublicabilidadPlan = {
  publicada: boolean;
  tipo: "PM" | "PC";
  estadoRiesgo: string | null;
  riesgoRetirado: boolean;
  totalAcciones: number;
  /** Closing mode (E04-6/E04-7): when true, plans without actions are not required. */
  esUltimaEdicion?: boolean;
};

/**
 * 2026-11-02 plan (PM/PC) publicability rule (+ E04-6 closing mode):
 * - Published edition is NEVER incomplete.
 * - Plan in closing mode (`esUltimaEdicion === true`) is NEVER incomplete.
 * - Plan under an Accepted or Retired risk is NEVER incomplete.
 * - Otherwise incomplete iff `totalAcciones === 0`.
 */
export function evaluarPublicabilidadPlan(entrada: EntradaPublicabilidadPlan): {
  incompleto: boolean;
  motivo: string | null;
} {
  if (entrada.publicada || entrada.esUltimaEdicion) return { incompleto: false, motivo: null };
  if (entrada.riesgoRetirado || esRiesgoAceptado(entrada.estadoRiesgo)) {
    return { incompleto: false, motivo: null };
  }
  if (entrada.totalAcciones === 0) {
    const tipoTexto = entrada.tipo === "PM" ? "mitigación" : "contingencia";
    return {
      incompleto: true,
      motivo: `Plan de ${tipoTexto} en edición activa sin ninguna acción asociada (requisito de publicabilidad).`,
    };
  }
  return { incompleto: false, motivo: null };
}

/**
 * Informational overdue check for actions.
 * Actions are NEVER marked incomplete in the tree; overdue dates are purely informational in the detail pane.
 */
export function esAccionVencida(
  accion: { fechaFinPrevista: string | null; fechaFinReal: string | null },
  hoyIso: string = new Date().toISOString().slice(0, 10),
): boolean {
  if (accion.fechaFinReal) return false;
  if (!accion.fechaFinPrevista) return false;
  return accion.fechaFinPrevista < hoyIso;
}

/** Summarizes incomplete counts without cascading child incompletes onto the edition flag. */
export function resumirPublicabilidad(
  edicionIncompleta: boolean,
  riesgos: readonly { incompleto: boolean; planes: readonly { incompleto: boolean }[] }[],
): {
  publicable: boolean;
  totalIncompletos: number;
  edicionIncompleta: boolean;
  riesgosIncompletos: number;
  planesIncompletos: number;
} {
  let riesgosIncompletos = 0;
  let planesIncompletos = 0;
  for (const r of riesgos) {
    if (r.incompleto) riesgosIncompletos += 1;
    for (const p of r.planes) {
      if (p.incompleto) planesIncompletos += 1;
    }
  }
  const totalIncompletos = (edicionIncompleta ? 1 : 0) + riesgosIncompletos + planesIncompletos;
  return {
    publicable: totalIncompletos === 0,
    totalIncompletos,
    edicionIncompleta,
    riesgosIncompletos,
    planesIncompletos,
  };
}

/** Sorts risks by Priority (nulls last) when retired are hidden, or by Risk ID/code when retired are shown. */
export function ordenarRiesgos<
  T extends { priorizacion: number | null; codigo: string; idRiesgo: number },
>(riesgos: readonly T[], incluirRetirados: boolean): T[] {
  return [...riesgos].sort((a, b) => {
    if (!incluirRetirados) {
      const pa = a.priorizacion ?? Number.MAX_SAFE_INTEGER;
      const pb = b.priorizacion ?? Number.MAX_SAFE_INTEGER;
      if (pa !== pb) return pa - pb;
    }
    const cmpCodigo = a.codigo.localeCompare(b.codigo, "es", { numeric: true });
    if (cmpCodigo !== 0) return cmpCodigo;
    return a.idRiesgo - b.idRiesgo;
  });
}

/** Checks whether a Técnico user is authorized for a project via expediente responsibles or authorized names string. */
export function tecnicoAutorizadoEnProyecto(
  usuario: { usuarioId: string; nombre: string },
  proyecto: {
    responsablesExpedienteIds: readonly number[];
    cadenaNombreAutorizados: string | null;
  },
): boolean {
  const idNum = Number(usuario.usuarioId);
  if (Number.isInteger(idNum) && proyecto.responsablesExpedienteIds.includes(idNum)) {
    return true;
  }
  const nombreNorm = normalizar(usuario.nombre);
  if (!nombreNorm || !proyecto.cadenaNombreAutorizados) return false;
  return proyecto.cadenaNombreAutorizados
    .split(/[;,]/)
    .some((token) => normalizar(token) === nombreNorm);
}
