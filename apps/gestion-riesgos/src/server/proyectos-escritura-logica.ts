/** Pure domain logic for Phase 2 Slice 2A: project lifecycle and offer risks. */

import { esFechaIsoCalendarioValida } from "../shared/proyectos-escritura.js";

const JURIDICAS_INTERNAS = new Set(["TSOL", "TME", "TDE"]);

function normalizarTexto(valor: string | null | undefined): string {
  return (valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function sumarDiasIso(iso: string, dias: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) throw new Error(`Fecha ISO no válida: ${iso}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d + dias));
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns true if `juridica` contains any legal-entity token outside TSOL, TME, TDE (case-insensitive).
 * Tokens are split on commas, semicolons, slashes, whitespace, or hyphens.
 */
export function detectarEnUte(juridica: string | null | undefined): boolean {
  const texto = juridica?.trim();
  if (!texto) return false;
  const tokens = texto
    .split(/[,;/\s-]+/)
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return false;
  return tokens.some((token) => !JURIDICAS_INTERNAS.has(token));
}

/** Text kept in the project for the signature date: `dd/mm/yyyy`, or null when there is none. */
export function escribirFechaFirma(fecha: Date | null): string | null {
  if (!fecha) return null;
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${dos(fecha.getDate())}/${dos(fecha.getMonth() + 1)}/${fecha.getFullYear()}`;
}

/** Reads a stored signature date, `dd/mm/yyyy` or `yyyy-mm-dd`, as ISO; null if it is not a date. */
export function leerFechaFirma(guardada: string | null): string | null {
  const iso = (guardada ?? "").trim().replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$2-$1");
  return esFechaIsoCalendarioValida(iso) ? iso : null;
}

/** Computes max(fechaRegistro + 7 days, hoy + 7 days) as YYYY-MM-DD. */
export function calcularFechaMaxPrimeraEdicion(fechaRegistroIso: string, hoyIso: string): string {
  const desdeRegistro = sumarDiasIso(fechaRegistroIso, 7);
  const desdeHoy = sumarDiasIso(hoyIso, 7);
  if (desdeRegistro >= desdeHoy) return desdeRegistro;
  return desdeHoy;
}

/** Builds the project name with `(GR0N)` suffix when ordinal > 1. */
export function calcularNombreProyecto(base: string, ordinal: number): string {
  const limpio = base.trim();
  if (ordinal <= 1) return limpio;
  const sufijo = `(GR${String(ordinal).padStart(2, "0")})`;
  if (limpio.endsWith(sufijo)) return limpio;
  return `${limpio} ${sufijo}`;
}

/** Builds the tree-node display name based on `paraInformeAvisos` and `ordinal`. */
export function calcularNombreParaNodo(
  nombreProyecto: string,
  paraInformeAvisos: "Sí" | "No",
  ordinal: number,
): string {
  const limpio = nombreProyecto.trim();
  if (paraInformeAvisos === "Sí") return limpio;
  return `${limpio} (${String(ordinal).padStart(2, "0")})`;
}

/** Generates the next sequential offer-risk code (`Re001`, `Re002`, ...). */
export function siguienteCodigoRiesgoOferta(codigosExistentes: readonly string[]): string {
  let max = 0;
  for (const cod of codigosExistentes) {
    const m = /^Re(\d+)$/i.exec(cod.trim());
    if (m?.[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `Re${String(max + 1).padStart(3, "0")}`;
}

/** Generates the next sequential edition risk code (`R001`, `R002`, ...). */
export function siguienteCodigoRiesgo(codigosExistentes: readonly string[]): string {
  let max = 0;
  for (const cod of codigosExistentes) {
    const m = /^R(\d+)$/i.exec(cod.trim());
    if (m?.[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `R${String(max + 1).padStart(3, "0")}`;
}

/** Detects whether a library risk entry is the placeholder reserved for retipification. */
export function esRiesgoBibliotecaParaRetipificar(item: {
  codigo?: string | null;
  tipo?: string | null;
  familia?: string | null;
}): boolean {
  const campos = [item.codigo, item.tipo, item.familia].map(normalizarTexto);
  return campos.some((c) => c.includes("retipificar"));
}

export type EntradaValidacionGestion = {
  proyecto: string | null | undefined;
  juridica: string | null | undefined;
  nombreProyecto: string | null | undefined;
  codigoDocumento: string | null | undefined;
  nombreUsuarioCalidad: string | null | undefined;
  elaborado: string | null | undefined;
  revisado: string | null | undefined;
  aprobado: string | null | undefined;
  paraInformeAvisos: string | null | undefined;
  enUte: string | null | undefined;
  tieneResponsablesAutorizados: boolean;
  existeOtroProyectoEnExpediente: boolean;
};

export type ResultadoValidacion = {
  ok: boolean;
  errores: string[];
  conflictoDuplicado: boolean;
};

/** Validates project creation/update rules (`Proyecto.MotivoNoOK`). */
export function validarDatosGestion(entrada: EntradaValidacionGestion): ResultadoValidacion {
  const errores: string[] = [];
  let conflictoDuplicado = false;

  if (!entrada.proyecto?.trim()) errores.push("El código de expediente es obligatorio.");
  if (!entrada.juridica?.trim()) errores.push("La jurídica es obligatoria.");
  if (!entrada.nombreProyecto?.trim()) errores.push("El nombre del proyecto es obligatorio.");
  if (!entrada.codigoDocumento?.trim()) errores.push("El código de documento es obligatorio.");
  if (!entrada.nombreUsuarioCalidad?.trim()) {
    errores.push("El responsable de Calidad es obligatorio.");
  }
  if (!entrada.elaborado?.trim()) errores.push("La persona que elabora es obligatoria.");
  if (!entrada.revisado?.trim()) errores.push("La persona que revisa es obligatoria.");
  if (!entrada.aprobado?.trim()) errores.push("La persona que aprueba es obligatoria.");

  if (
    entrada.elaborado?.trim() &&
    entrada.revisado?.trim() &&
    entrada.elaborado.trim().toLowerCase() === entrada.revisado.trim().toLowerCase()
  ) {
    errores.push("La persona que elabora no puede ser la misma que revisa.");
  }

  if (entrada.paraInformeAvisos !== "Sí" && entrada.paraInformeAvisos !== "No") {
    errores.push("El indicador «Para informes y avisos» debe ser «Sí» o «No».");
  }
  if (entrada.enUte !== "Sí" && entrada.enUte !== "No") {
    errores.push("El indicador «En UTE» debe ser «Sí» o «No».");
  }

  if (!entrada.tieneResponsablesAutorizados) {
    errores.push("El expediente no tiene responsables autorizados registrados.");
  }

  if (entrada.paraInformeAvisos !== "No" && entrada.existeOtroProyectoEnExpediente) {
    conflictoDuplicado = true;
    errores.push(
      "Ya existe una gestión de riesgo para este expediente. Para crear otra gestión adicional, marque «Para informes y avisos» como «No».",
    );
  }

  return { ok: errores.length === 0, errores, conflictoDuplicado };
}

export type EntradaValidacionRiesgoOferta = {
  esEdicionUnoActiva: boolean;
  descripcion: string | null | undefined;
  causaRaiz: string | null | undefined;
  fechaDetectado: string | null | undefined;
  hoyIso: string;
  trasladar: string | null | undefined;
  motivoNoIntegrado: string | null | undefined;
  requiereRiesgoDeBiblioteca: boolean;
  codRiesgoBiblioteca: string | null | undefined;
  esRiesgoBibliotecaParaRetipificar: boolean;
  existeDuplicadoEnOferta: boolean;
  existeDuplicadoEnRiesgosEdicion: boolean;
};

/** Validates offer-risk creation/update rules (`RiesgoExterno.MotivoNoOK`). */
export function validarRiesgoOferta(entrada: EntradaValidacionRiesgoOferta): ResultadoValidacion {
  const errores: string[] = [];
  let conflictoDuplicado = false;

  if (!entrada.esEdicionUnoActiva) {
    errores.push(
      "Solo se pueden gestionar riesgos de oferta cuando la edición activa es la edición 1 sin publicar.",
    );
  }

  if (!entrada.descripcion?.trim()) {
    errores.push("La descripción del riesgo de oferta es obligatoria.");
  }

  const fecha = entrada.fechaDetectado?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    errores.push("La fecha de detección es obligatoria y debe tener formato AAAA-MM-DD.");
  } else if (fecha > entrada.hoyIso) {
    errores.push("La fecha de detección no puede ser posterior a la fecha actual.");
  }

  if (entrada.trasladar !== "Sí" && entrada.trasladar !== "No") {
    errores.push("El indicador «Trasladar» debe ser «Sí» o «No».");
  }

  if (entrada.trasladar === "No" && !entrada.motivoNoIntegrado?.trim()) {
    errores.push("Debe indicar el motivo de no integración cuando el riesgo no se traslada.");
  }

  if (entrada.requiereRiesgoDeBiblioteca) {
    if (!entrada.codRiesgoBiblioteca?.trim()) {
      errores.push("Debe seleccionar un riesgo de la biblioteca.");
    }
    if (!entrada.causaRaiz?.trim()) {
      errores.push("La causa raíz es obligatoria.");
    }
    if (entrada.esRiesgoBibliotecaParaRetipificar) {
      errores.push("Un riesgo de oferta no puede usar un riesgo tipo marcado para retipificar.");
    }
  } else if (entrada.esRiesgoBibliotecaParaRetipificar) {
    errores.push("Un riesgo de oferta no puede usar un riesgo tipo marcado para retipificar.");
  }

  if (entrada.existeDuplicadoEnOferta) {
    conflictoDuplicado = true;
    errores.push("Ya existe un riesgo de oferta con la misma descripción en esta edición.");
  }

  if (entrada.trasladar === "Sí" && entrada.existeDuplicadoEnRiesgosEdicion) {
    conflictoDuplicado = true;
    const repetido = entrada.requiereRiesgoDeBiblioteca
      ? "la misma descripción y causa raíz"
      : "la misma descripción";
    errores.push(`Ya existe un riesgo con ${repetido} en la edición activa del proyecto.`);
  }

  return { ok: errores.length === 0, errores, conflictoDuplicado };
}

/** Case- and accent-insensitive text comparison helper for duplicate detection. */
export function mismoTextoNormalizado(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const na = normalizarTexto(a);
  const nb = normalizarTexto(b);
  return na.length > 0 && na === nb;
}

/**
 * Priority proposed for a new risk (`Riesgo.cls:3753`): the highest one plus 1 if it fits in the
 * number of risks not withdrawn plus 1; otherwise, the lowest free one.
 */
export function priorizacionPropuesta(
  riesgos: readonly { priorizacion: number | null; fecharetirado: Date | null }[],
): number {
  const noRetirados = riesgos.filter((r) => r.fecharetirado == null);
  const usadas = new Set(noRetirados.map((r) => r.priorizacion ?? 0));
  const siguiente = Math.max(0, ...usadas) + 1;
  if (siguiente <= noRetirados.length + 1) return siguiente;
  let libre = 1;
  while (usadas.has(libre)) libre += 1;
  return libre;
}
