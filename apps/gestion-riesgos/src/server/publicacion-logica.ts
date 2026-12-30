/**
 * Pure domain logic for Phase 5 Slice 5A:
 * - CAP-12: Annexes, unified context scope (#264/#332), naming, uniqueness, UTE & Supplier evidence titles.
 * - CAP-14: Live publicability report (`EdicionPublicableSegunCierre`, E04-6 `4608419` closing dispensation),
 *   proposal/rejection/notes rules, and general data resolution (`GR-116`).
 */

import {
  type BloqueoEdicion,
  type ComprobacionPublicabilidad,
  type EstadoPropuesta,
  EXTENSIONES_ANEXO,
  type InformePublicabilidad,
  type RiesgoPublicabilidad,
  type TipoEventoLogPublicacion,
} from "../shared/anexos-publicacion.js";
import { evaluarFichaRiesgoCompleta } from "./planes-logica.js";
import { esRiesgoAceptado, esRiesgoRetirado, esSi } from "./publicabilidad.js";

const RESERVADO_WINDOWS = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

function normalizarTexto(valor: string | null | undefined): string {
  return (valor ?? "").trim().normalize("NFC").toLowerCase();
}

function normalizarSinTildes(valor: string | null | undefined): string {
  return (valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Extracts the lowercase extension of a filename (without leading dot), or empty string if absent. */
export function extraerExtensionArchivo(nombreArchivo: string): string {
  const limpio = nombreArchivo.trim();
  const ultimoPunto = limpio.lastIndexOf(".");
  if (ultimoPunto <= 0 || ultimoPunto === limpio.length - 1) return "";
  return limpio.slice(ultimoPunto + 1).toLowerCase();
}

/** Validates an uploaded filename and extension against allowed extensions and OS safety constraints. */
export function validarNombreArchivoSubida(nombreArchivo: string): {
  ok: boolean;
  extension: string;
  error: string | null;
} {
  const limpio = nombreArchivo.trim();
  if (!limpio) {
    return { ok: false, extension: "", error: "Debe seleccionar un fichero válido." };
  }
  if (/[\\/]/.test(limpio) || limpio.includes("..")) {
    return { ok: false, extension: "", error: "El nombre del fichero no es válido." };
  }
  const base = limpio.split(".")[0] ?? "";
  if (RESERVADO_WINDOWS.test(base) || RESERVADO_WINDOWS.test(limpio)) {
    return {
      ok: false,
      extension: "",
      error: "El nombre del fichero está reservado por el sistema.",
    };
  }
  const extension = extraerExtensionArchivo(limpio);
  if (!extension || !EXTENSIONES_ANEXO.includes(extension)) {
    return {
      ok: false,
      extension,
      error: `El tipo de fichero «.${extension || "sin extensión"}» no está permitido.`,
    };
  }
  return { ok: true, extension, error: null };
}

/**
 * Validates annex upload scope per unified context rule (`#264`/`#332`, `modAnexosContexto.bas:10-71, 272-290`):
 * - `plan` scope MUST be rejected (`PermiteAltaAnexo = False`).
 * - Allowed targets: `edicion`, `riesgo`, `accion`.
 */
export function validarAmbitoAltaAnexo(ambito: string): {
  ok: boolean;
  ambito: "edicion" | "riesgo" | "accion" | null;
  error: string | null;
} {
  const norm = normalizarSinTildes(ambito);
  if (norm === "plan") {
    return {
      ok: false,
      ambito: null,
      error:
        "No se permite adjuntar anexos directamente a un plan; seleccione la edición, un riesgo o una acción.",
    };
  }
  if (norm === "edicion" || norm === "riesgo" || norm === "accion") {
    return { ok: true, ambito: norm, error: null };
  }
  return {
    ok: false,
    ambito: null,
    error: "El ámbito del anexo no es válido. Debe ser edición, riesgo o acción.",
  };
}

/** Case-insensitive duplicate title check within the visible scope of annexes. */
export function esTituloAnexoDuplicado(
  titulo: string,
  existentes: readonly { idAnexo: number; titulo: string | null }[],
  excluirIdAnexo?: number,
): boolean {
  const objetivo = normalizarTexto(titulo);
  if (!objetivo) return false;
  return existentes.some(
    (item) =>
      (excluirIdAnexo == null || item.idAnexo !== excluirIdAnexo) &&
      normalizarTexto(item.titulo) === objetivo,
  );
}

/** Sanitizes a legacy risk unique code for safe filename construction. */
function sanitizarPrefijoCodigo(codigo: string): string {
  const reemplazado = [...codigo.trim()]
    .map((ch) => {
      const cp = ch.charCodeAt(0);
      return cp < 0x20 || cp === 0x7f || '\\/:*?"<>|'.includes(ch) ? "_" : ch;
    })
    .join("")
    .replace(/_+/g, "_")
    .replace(/[. ]+$/g, "");
  return reemplazado || "ANEXO";
}

/**
 * Generates legacy-compatible annex filenames avoiding collisions with existing files:
 * - Edition scope: `<PPP>E<EEE>_<XX>.<ext>` (e.g. `001E003_01.pdf`)
 * - Risk / Action scope: `<CodigoUnico>_<XX>.<ext>` (e.g. `EXP-PRUEBA-01-R001_01.pdf`)
 */
export function construirNombreArchivoAnexo(params: {
  ambito: "edicion" | "riesgo" | "accion";
  idProyecto: number;
  edicion: number;
  codigoUnico?: string | null;
  extension: string;
  nombresExistentes: readonly (string | null | undefined)[];
}): string {
  const ext = params.extension.trim().toLowerCase().replace(/^\.+/, "");
  const prefijo =
    params.ambito === "edicion"
      ? `${String(params.idProyecto).padStart(3, "0")}E${String(params.edicion).padStart(3, "0")}`
      : sanitizarPrefijoCodigo(params.codigoUnico ?? `P${params.idProyecto}E${params.edicion}`);

  const existentesLower = new Set(
    params.nombresExistentes
      .map((n) => n?.trim().toLowerCase())
      .filter((n): n is string => Boolean(n)),
  );

  // Extract highest existing ordinal for this prefix so numbering stays monotonic.
  const regexOrdinal = new RegExp(
    `^${prefijo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}_(\\d+)\\.[^.]+$`,
    "i",
  );
  let maxOrdinal = 0;
  for (const nombre of existentesLower) {
    const match = regexOrdinal.exec(nombre);
    if (match?.[1]) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > maxOrdinal) maxOrdinal = n;
    }
  }

  let ordinal = maxOrdinal + 1;
  while (ordinal < 10_000) {
    const sufijo = String(ordinal).padStart(2, "0");
    const candidato = `${prefijo}_${sufijo}.${ext}`;
    if (!existentesLower.has(candidato.toLowerCase())) {
      return candidato;
    }
    ordinal += 1;
  }
  return `${prefijo}_${Date.now()}.${ext}`;
}

/** Auto-title for UTE agreement evidence (`GR-098`). */
export function tituloEvidenciaUte(edicion: number): string {
  return `ED ${edicion} Acuerdo tratamiento Riesgos con miembros de UTE`;
}

/** Auto-title for supplier agreement evidence (`GR-099`). */
export function tituloEvidenciaSuministrador(edicion: number, nombreSuministrador: string): string {
  const limpio = nombreSuministrador.trim() || "Suministrador";
  return `ED ${edicion} Acuerdo tratamiento Riesgos con Suministrador ${limpio}`.slice(0, 255);
}

/**
 * Resolves edition general sign-off fields (`GR-116`):
 * - Published edition uses `Edicion.Elaborado/Revisado/Aprobado` (fallback `Proyecto.*`).
 * - Active edition uses `Proyecto.Elaborado/Revisado/Aprobado` (fallback `Edicion.*`).
 */
export function resolverFirmantesEdicion(params: {
  publicada: boolean;
  edicion: { elaborado: string | null; revisado: string | null; aprobado: string | null };
  proyecto: { elaborado: string | null; revisado: string | null; aprobado: string | null };
}): {
  elaborado: string | null;
  revisado: string | null;
  aprobado: string | null;
} {
  if (params.publicada) {
    return {
      elaborado: params.edicion.elaborado?.trim() || params.proyecto.elaborado?.trim() || null,
      revisado: params.edicion.revisado?.trim() || params.proyecto.revisado?.trim() || null,
      aprobado: params.edicion.aprobado?.trim() || params.proyecto.aprobado?.trim() || null,
    };
  }
  return {
    elaborado: params.proyecto.elaborado?.trim() || params.edicion.elaborado?.trim() || null,
    revisado: params.proyecto.revisado?.trim() || params.edicion.revisado?.trim() || null,
    aprobado: params.proyecto.aprobado?.trim() || params.edicion.aprobado?.trim() || null,
  };
}

/** Resolves the current proposal lifecycle state for an edition. */
export function resolverEstadoPropuesta(edicion: {
  publicada: boolean;
  fechaPreparadaParaPublicar: string | null;
  propuestaRechazadaFecha: string | null;
}): EstadoPropuesta {
  if (edicion.publicada) return "publicada";
  if (edicion.fechaPreparadaParaPublicar) return "propuesta";
  if (edicion.propuestaRechazadaFecha) return "rechazada";
  return "pendiente";
}

/** Classifies a row from `tblogpublicaciones` into a user-facing event type. */
export function clasificarEventoLogPublicacion(fila: {
  fechapublicacion: Date | string | null;
  propuestarechazadaporcalidadfecha: Date | string | null;
  fechapreparadaparapublicarquitar: Date | string | null;
  fechapreparadaparapublicar: Date | string | null;
}): TipoEventoLogPublicacion {
  if (fila.fechapublicacion != null) return "publicacion";
  if (fila.propuestarechazadaporcalidadfecha != null) return "rechazo";
  if (fila.fechapreparadaparapublicarquitar != null) return "retirada_propuesta";
  if (fila.fechapreparadaparapublicar != null) return "propuesta";
  return "registro";
}

export type EntradaRiesgoPublicabilidad = {
  idRiesgo: number;
  codigo: string;
  descripcion: string | null;
  estado: string | null;
  fecharetirado: Date | string | null;
  fechacerrado?: Date | string | null;
  entidaddetecta: string | null;
  fechadetectado: Date | string | null;
  plazo: string | null;
  coste: string | null;
  calidad: string | null;
  impactoglobal: string | null;
  vulnerabilidad: string | null;
  valoracion: string | null;
  mitigacion: string | null;
  requiereplancontingencia: string | null;
  priorizacion: number | null;
  hayerrorenriesgo: string | null;
  codriesgobiblioteca: string | null;
  riesgopendienteretipificacion: string | null;
  fechariesgoretipificado: Date | string | null;
  fechajustificacionaceptacionriesgo?: Date | string | null;
  fechaaprobacionaceptacionporcalidad?: Date | string | null;
  fecharechazoaceptacionporcalidad?: Date | string | null;
  fechajustificacionretiroriesgo?: Date | string | null;
  fechaaprobacionretiroporcalidad?: Date | string | null;
  fecharechazoretiroporcalidad?: Date | string | null;
  planesPm: readonly { totalAcciones: number }[];
  planesPc: readonly { totalAcciones: number }[];
};

export type EntradaInformePublicabilidad = {
  publicada: boolean;
  modoCierre: boolean;
  enUte: boolean;
  tieneEvidenciaUte: boolean;
  suministradores: readonly { nombre: string; tieneEvidencia: boolean }[];
  riesgos: readonly EntradaRiesgoPublicabilidad[];
};

const ESTADOS_VISADO_BLOQUEANTES = new Set([
  "aceptadosinvisar",
  "aceptadorechazado",
  "retiradosinvisar",
  "retiradorechazado",
]);

function esRiesgoCerradoORetiradoAprobado(r: EntradaRiesgoPublicabilidad): boolean {
  const est = normalizarSinTildes(r.estado);
  if (est === "cerrado") return true;
  if (ESTADOS_VISADO_BLOQUEANTES.has(est)) return false;
  if (
    r.fechajustificacionretiroriesgo != null &&
    r.fechaaprobacionretiroporcalidad == null &&
    r.fecharechazoretiroporcalidad == null
  ) {
    return false;
  }
  return esRiesgoRetirado({ estado: r.estado, fecharetirado: r.fecharetirado });
}

function esVisadoPendienteORechazado(r: EntradaRiesgoPublicabilidad): boolean {
  const est = normalizarSinTildes(r.estado);
  if (ESTADOS_VISADO_BLOQUEANTES.has(est)) return true;
  if (
    r.fechajustificacionretiroriesgo != null &&
    r.fechaaprobacionretiroporcalidad == null &&
    r.fecharechazoretiroporcalidad == null
  ) {
    return true;
  }
  return false;
}

/**
 * Evaluates full live publicability (`EdicionPublicableSegunCierre`, `GR-107`, `GR-114`, `GR-131`):
 * - Published editions are always publishable with zero blockers.
 * - Edition checks: `ute_evidence` (if `enUte`), `supplier_evidence` (every supplier row must have an annex).
 * - Per-risk checks for active (non-retired, non-closed) risks:
 *   - Valuation & required fields (`ficha_completa` + `hayerrorenriesgo`)
 *   - Pending library retipification (`R-PR-30`)
 *   - Pending or rejected Calidad visa (acceptance / retirement)
 *   - Prioritization (`1..N` unique) — **dispensed when `modoCierre === true` (E04-6 `4608419`)**
 *   - Mitigation plan & actions (for non-accepted risks) — **dispensed when `modoCierre === true` (E04-6 `4608419`)**
 *   - Contingency plan & actions (when required & non-accepted) — **dispensed when `modoCierre === true` (E04-6 `4608419`)**
 */
export function evaluarInformePublicabilidad(
  entrada: EntradaInformePublicabilidad,
): InformePublicabilidad {
  if (entrada.publicada) {
    return {
      publicable: true,
      modoCierre: entrada.modoCierre,
      totalBloqueos: 0,
      bloqueosEdicion: [],
      checksEdicion: [],
      riesgosBloqueantes: [],
      riesgosEvaluados: [],
      errores: [],
    };
  }

  const checksEdicion: ComprobacionPublicabilidad[] = [];
  const bloqueosEdicion: BloqueoEdicion[] = [];

  // 1. UTE evidence check
  if (entrada.enUte) {
    const okUte = entrada.tieneEvidenciaUte;
    const detalleUte = okUte
      ? "Evidencia UTE adjuntada en la edición."
      : "El proyecto está en UTE y falta adjuntar el anexo de evidencia UTE en esta edición.";
    checksEdicion.push({
      clave: "ute_evidence",
      etiqueta: "Evidencia UTE",
      correcto: okUte,
      detalle: detalleUte,
      dispensadoPorCierre: false,
    });
    if (!okUte) {
      bloqueosEdicion.push({ clave: "ute_evidence", mensaje: detalleUte });
    }
  } else {
    checksEdicion.push({
      clave: "ute_evidence",
      etiqueta: "Evidencia UTE",
      correcto: true,
      detalle: "No requerida (el proyecto no está en UTE).",
      dispensadoPorCierre: false,
    });
  }

  // 2. Supplier evidence check
  if (entrada.suministradores.length > 0) {
    const pendientes = entrada.suministradores.filter((s) => !s.tieneEvidencia);
    const okSum = pendientes.length === 0;
    const detalleSum = okSum
      ? `Todos los suministradores (${entrada.suministradores.length}) cuentan con evidencia adjunta.`
      : `Falta adjuntar el acuerdo de tratamiento de riesgos para ${pendientes.length} suministrador(es): ${pendientes.map((s) => s.nombre).join(", ")}.`;
    checksEdicion.push({
      clave: "supplier_evidence",
      etiqueta: "Evidencia de suministradores",
      correcto: okSum,
      detalle: detalleSum,
      dispensadoPorCierre: false,
    });
    if (!okSum) {
      bloqueosEdicion.push({ clave: "supplier_evidence", mensaje: detalleSum });
    }
  } else {
    checksEdicion.push({
      clave: "supplier_evidence",
      etiqueta: "Evidencia de suministradores",
      correcto: true,
      detalle: "No hay suministradores asignados a esta edición.",
      dispensadoPorCierre: false,
    });
  }

  // Track prioritization duplicates across active non-retired risks.
  const riesgosActivos = entrada.riesgos.filter((r) => !esRiesgoCerradoORetiradoAprobado(r));
  const totalActivos = riesgosActivos.length;
  const conteoPrioridad = new Map<number, number>();
  for (const r of riesgosActivos) {
    if (r.priorizacion != null && Number.isInteger(r.priorizacion)) {
      conteoPrioridad.set(r.priorizacion, (conteoPrioridad.get(r.priorizacion) ?? 0) + 1);
    }
  }

  const riesgosEvaluados: RiesgoPublicabilidad[] = entrada.riesgos.map((r) => {
    const retiradoOCerrado = esRiesgoCerradoORetiradoAprobado(r);
    if (retiradoOCerrado) {
      return {
        idRiesgo: r.idRiesgo,
        codigo: r.codigo,
        descripcion: r.descripcion?.trim() || "",
        estado: r.estado?.trim() || "Retirado",
        valoracion: r.valoracion,
        priorizacion: r.priorizacion,
        retirado: true,
        publicable: true,
        errores: [],
        checks: [],
      };
    }

    const checks: ComprobacionPublicabilidad[] = [];
    const erroresRiesgo: string[] = [];

    // Check 1: Required fields + valoracion + hayerrorenriesgo
    const ficha = evaluarFichaRiesgoCompleta({
      descripcion: r.descripcion,
      codigoriesgo: r.codigo,
      entidaddetecta: r.entidaddetecta,
      fechadetectado: r.fechadetectado,
      plazo: r.plazo,
      coste: r.coste,
      calidad: r.calidad,
      vulnerabilidad: r.vulnerabilidad,
      mitigacion: r.mitigacion,
    });
    const faltantes = [...ficha.faltantes];
    if (!r.impactoglobal?.trim()) faltantes.push("impacto global");
    if (!r.valoracion?.trim()) faltantes.push("valoración");
    const hayErrorLegacy = esSi(r.hayerrorenriesgo);
    const okFicha = faltantes.length === 0 && !hayErrorLegacy;
    const detalleFicha = okFicha
      ? "Ficha de identificación y valoración completa."
      : hayErrorLegacy && faltantes.length === 0
        ? "El riesgo presenta errores pendientes de corrección."
        : `Faltan datos obligatorios en la ficha del riesgo (${faltantes.join(", ")}).`;
    checks.push({
      clave: "ficha_completa",
      etiqueta: "Ficha y valoración",
      correcto: okFicha,
      detalle: detalleFicha,
      dispensadoPorCierre: false,
    });
    if (!okFicha) erroresRiesgo.push(detalleFicha);

    // Check 2: Pending retipification (R-PR-30)
    const pendienteRetip =
      (esSi(r.riesgopendienteretipificacion) ||
        normalizarSinTildes(r.codriesgobiblioteca) === "r-pr-30") &&
      r.fechariesgoretipificado == null;
    if (pendienteRetip) {
      const msg = "El riesgo está pendiente de retipificación por Calidad (código R-PR-30).";
      checks.push({
        clave: "retipificacion",
        etiqueta: "Retipificación de biblioteca",
        correcto: false,
        detalle: msg,
        dispensadoPorCierre: false,
      });
      erroresRiesgo.push(msg);
    }

    // Check 3: Pending / rejected Calidad visa (acceptance or retirement)
    const visadoBloquea = esVisadoPendienteORechazado(r);
    if (visadoBloquea) {
      const msg = `El riesgo se encuentra en estado «${r.estado?.trim() || "Pendiente de visado"}» y requiere resolución de Calidad antes de publicar.`;
      checks.push({
        clave: "visado_calidad",
        etiqueta: "Visado de Calidad",
        correcto: false,
        detalle: msg,
        dispensadoPorCierre: false,
      });
      erroresRiesgo.push(msg);
    }

    // Check 4: Prioritization (dispensed in closing mode E04-6)
    if (entrada.modoCierre) {
      checks.push({
        clave: "priorizacion",
        etiqueta: "Priorización",
        correcto: true,
        detalle: "Dispensada por propuesta de última edición de cierre.",
        dispensadoPorCierre: true,
      });
    } else {
      const prioValida =
        r.priorizacion != null &&
        Number.isInteger(r.priorizacion) &&
        r.priorizacion >= 1 &&
        r.priorizacion <= totalActivos &&
        (conteoPrioridad.get(r.priorizacion) ?? 0) === 1;
      const detallePrio = prioValida
        ? `Prioridad ${r.priorizacion} asignada correctamente.`
        : r.priorizacion == null
          ? "El riesgo no tiene priorización asignada."
          : (conteoPrioridad.get(r.priorizacion) ?? 0) > 1
            ? `La priorización ${r.priorizacion} está duplicada en esta edición.`
            : `La priorización (${r.priorizacion}) está fuera del rango válido 1..${totalActivos}.`;
      checks.push({
        clave: "priorizacion",
        etiqueta: "Priorización",
        correcto: prioValida,
        detalle: detallePrio,
        dispensadoPorCierre: false,
      });
      if (!prioValida) erroresRiesgo.push(detallePrio);
    }

    // Check 5: Mitigation plan & actions (dispensed in closing mode E04-6 and for accepted risks)
    const esAceptado =
      esRiesgoAceptado(r.estado) || normalizarSinTildes(r.mitigacion) === "aceptar";
    if (!esAceptado) {
      if (entrada.modoCierre) {
        checks.push({
          clave: "plan_mitigacion",
          etiqueta: "Plan de mitigación",
          correcto: true,
          detalle: "Dispensado por propuesta de última edición de cierre.",
          dispensadoPorCierre: true,
        });
      } else {
        const tienePm = r.planesPm.length > 0;
        const algunPmVacio = r.planesPm.some((p) => p.totalAcciones === 0);
        const okPm = tienePm && !algunPmVacio;
        const detallePm = !tienePm
          ? "El riesgo requiere al menos un plan de mitigación con acciones."
          : algunPmVacio
            ? "Existe un plan de mitigación sin ninguna acción asociada."
            : "Plan de mitigación completo con acciones.";
        checks.push({
          clave: "plan_mitigacion",
          etiqueta: "Plan de mitigación",
          correcto: okPm,
          detalle: detallePm,
          dispensadoPorCierre: false,
        });
        if (!okPm) erroresRiesgo.push(detallePm);
      }
    }

    // Check 6: Contingency plan & actions (when required & non-accepted; dispensed in closing mode E04-6)
    const requierePc = esSi(r.requiereplancontingencia);
    if (requierePc && !esAceptado) {
      if (entrada.modoCierre) {
        checks.push({
          clave: "plan_contingencia",
          etiqueta: "Plan de contingencia",
          correcto: true,
          detalle: "Dispensado por propuesta de última edición de cierre.",
          dispensadoPorCierre: true,
        });
      } else {
        const tienePc = r.planesPc.length > 0;
        const algunPcVacio = r.planesPc.some((p) => p.totalAcciones === 0);
        const okPc = tienePc && !algunPcVacio;
        const detallePc = !tienePc
          ? "El riesgo requiere un plan de contingencia con acciones."
          : algunPcVacio
            ? "Existe un plan de contingencia sin ninguna acción asociada."
            : "Plan de contingencia completo con acciones.";
        checks.push({
          clave: "plan_contingencia",
          etiqueta: "Plan de contingencia",
          correcto: okPc,
          detalle: detallePc,
          dispensadoPorCierre: false,
        });
        if (!okPc) erroresRiesgo.push(detallePc);
      }
    }

    return {
      idRiesgo: r.idRiesgo,
      codigo: r.codigo,
      descripcion: r.descripcion?.trim() || "",
      estado: r.estado?.trim() || "Sin estado",
      valoracion: r.valoracion,
      priorizacion: r.priorizacion,
      retirado: false,
      publicable: erroresRiesgo.length === 0,
      errores: erroresRiesgo,
      checks,
    };
  });

  const riesgosBloqueantes = riesgosEvaluados.filter((r) => !r.publicable);
  const errores: string[] = [
    ...bloqueosEdicion.map((b) => b.mensaje),
    ...riesgosBloqueantes.flatMap((r) => r.errores.map((e) => `${r.codigo}: ${e}`)),
  ];
  const totalBloqueos = bloqueosEdicion.length + riesgosBloqueantes.length;

  return {
    publicable: totalBloqueos === 0,
    modoCierre: entrada.modoCierre,
    totalBloqueos,
    bloqueosEdicion,
    checksEdicion,
    riesgosBloqueantes,
    riesgosEvaluados,
    errores,
  };
}

/** Computes supplier sync diff (to insert & obsolete rows to delete) from eligible IDs. */
export function calcularDiferenciaSuministradores(
  existentes: readonly { id: number; idSuministrador: number }[],
  elegiblesIds: readonly number[],
): {
  aInsertar: number[];
  aEliminarIds: number[];
} {
  const elegiblesSet = new Set(elegiblesIds.filter((id) => Number.isInteger(id) && id > 0));
  const existentesPorSum = new Set(existentes.map((e) => e.idSuministrador));

  const aInsertar = [...elegiblesSet].filter((idSum) => !existentesPorSum.has(idSum));
  const aEliminarIds = existentes
    .filter((e) => !elegiblesSet.has(e.idSuministrador))
    .map((e) => e.id);

  return { aInsertar, aEliminarIds };
}
