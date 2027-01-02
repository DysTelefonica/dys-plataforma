/** Pure domain logic for Phase 3 Slice 3A: risk CRUD, valuation, retipification, deletion guards, and GR-153 next publication date. */

import {
  buscarValoracionEnMatriz,
  CODIGO_BIBLIOTECA_RETIPIFICAR,
  calcularImpactoGlobal,
  calcularRequierePlanContingencia,
  ENTIDADES_DETECTA,
  ESTRATEGIAS_MITIGACION,
  type MatrizValoracionItem,
  NIVELES_IMPACTO,
  ORIGENES_RIESGO,
} from "../shared/riesgos-escritura.js";
import type { EstadoRiesgo } from "./estado-riesgo.js";
import { mismoTextoNormalizado } from "./proyectos-escritura-logica.js";

export {
  buscarValoracionEnMatriz,
  CODIGO_BIBLIOTECA_RETIPIFICAR,
  calcularImpactoGlobal,
  calcularRequierePlanContingencia,
};

const ORIGENES_VALIDOS = new Set<string>(ORIGENES_RIESGO);
const NIVELES_VALIDOS = new Set<string>(NIVELES_IMPACTO);
const ENTIDADES_VALIDAS = new Set<string>(ENTIDADES_DETECTA);

function normalizar(valor: string | null | undefined): string {
  return (valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Adds `dias` calendar days to an ISO `YYYY-MM-DD` date string (UTC-safe). */
export function sumarDiasIso(iso: string, dias: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) throw new Error(`Invalid ISO date: ${iso}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}

/** Adds `meses` calendar months to an ISO `YYYY-MM-DD` date string, clamping day to month end (matches VBA DateAdd). */
export function sumarMesesIso(iso: string, meses: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) throw new Error(`Invalid ISO date: ${iso}`);
  const y = Number(match[1]);
  const m = Number(match[2]) - 1 + meses;
  const d = Number(match[3]);
  const targetYear = y + Math.floor(m / 12);
  const targetMonth = ((m % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return new Date(Date.UTC(targetYear, targetMonth, clampedDay)).toISOString().slice(0, 10);
}

/** Generates the next sequential risk code within an edition (`R001`, `R002`, ...) matching `Edicion.cls:1374`. */
export function siguienteCodigoRiesgoEnEdicion(codigosExistentes: readonly string[]): string {
  let maxOrdinal = 0;
  for (const raw of codigosExistentes) {
    const limpio = raw.trim();
    const match = /^R(\d+)$/i.exec(limpio);
    if (match?.[1]) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > maxOrdinal) maxOrdinal = n;
    } else if (limpio.length >= 3 && /^\d{3}$/.test(limpio.slice(-3))) {
      const n = Number(limpio.slice(-3));
      if (Number.isInteger(n) && n > maxOrdinal) maxOrdinal = n;
    }
  }
  return `R${String(maxOrdinal + 1).padStart(3, "0")}`;
}

/** Builds `codigounico = padStart(idProyecto, 3, "0") + codigoRiesgo` (`Riesgo.cls:2177`). */
export function calcularCodigoUnico(idProyecto: number, codigoRiesgo: string): string {
  return `${String(idProyecto).padStart(3, "0")}${codigoRiesgo.trim()}`;
}

/** Checks whether a library code is the special retipification placeholder (`R-PR-30`). */
export function esCodigoRetipificacion(codigo: string | null | undefined): boolean {
  return (codigo ?? "").trim().toUpperCase() === CODIGO_BIBLIOTECA_RETIPIFICAR;
}

/**
 * Walks ancestors starting from `idRiesgoPrincipal` (up to `maxSaltos = 100` hops) to forbid self-links and cycles.
 */
export function detectarCicloRiesgoPrincipal(
  idRiesgoActual: number | null,
  idRiesgoPrincipal: number | null | undefined,
  padrePorId: ReadonlyMap<number, number | null>,
  maxSaltos = 100,
): boolean {
  if (idRiesgoPrincipal == null) return false;
  if (idRiesgoActual != null && idRiesgoPrincipal === idRiesgoActual) return true;

  const visitados = new Set<number>();
  let actual: number | null | undefined = idRiesgoPrincipal;
  let saltos = 0;

  while (actual != null) {
    if (idRiesgoActual != null && actual === idRiesgoActual) return true;
    if (visitados.has(actual)) return true;
    visitados.add(actual);
    saltos += 1;
    if (saltos > maxSaltos) return true;
    actual = padrePorId.get(actual) ?? null;
  }

  return false;
}

export type EstadoRetipificacion = {
  codRiesgoBiblioteca: string | null;
  riesgoPendienteRetipificacion: "Sí" | "No" | null;
  fechaRiesgoParaRetipificar: string | null;
  fechaRiesgoRetipificado: string | null;
};

/**
 * Computes retipification columns (`R-PR-30` lifecycle) on create or update.
 * - Without library: clears all library and retipification fields.
 * - Special code `R-PR-30`: sets `riesgopendienteretipificacion = "Sí"`, `fechariesgopararetipificar = hoyIso`.
 * - Switching away from `R-PR-30` to another library code: sets `riesgopendienteretipificacion = "No"`,
 *   `fechariesgopararetipificar = null`, `fechariesgoretipificado = hoyIso`.
 */
export function calcularEstadoRetipificacion(entrada: {
  requiereBiblioteca: boolean;
  codigoAnterior: string | null | undefined;
  codigoNuevo: string | null | undefined;
  fechaRetipificadoAnterior?: string | null;
  hoyIso: string;
}): EstadoRetipificacion {
  if (!entrada.requiereBiblioteca) {
    return {
      codRiesgoBiblioteca: null,
      riesgoPendienteRetipificacion: null,
      fechaRiesgoParaRetipificar: null,
      fechaRiesgoRetipificado: null,
    };
  }

  const nuevo = entrada.codigoNuevo?.trim() || null;
  const eraRetip = esCodigoRetipificacion(entrada.codigoAnterior);
  const esRetip = esCodigoRetipificacion(nuevo);

  if (esRetip) {
    return {
      codRiesgoBiblioteca: CODIGO_BIBLIOTECA_RETIPIFICAR,
      riesgoPendienteRetipificacion: "Sí",
      fechaRiesgoParaRetipificar: entrada.hoyIso,
      fechaRiesgoRetipificado: entrada.fechaRetipificadoAnterior ?? null,
    };
  }

  if (eraRetip && nuevo) {
    return {
      codRiesgoBiblioteca: nuevo,
      riesgoPendienteRetipificacion: "No",
      fechaRiesgoParaRetipificar: null,
      fechaRiesgoRetipificado: entrada.hoyIso,
    };
  }

  return {
    codRiesgoBiblioteca: nuevo,
    riesgoPendienteRetipificacion: "No",
    fechaRiesgoParaRetipificar: null,
    fechaRiesgoRetipificado: entrada.fechaRetipificadoAnterior ?? null,
  };
}

export type CamposAceptacion = {
  fechamitigacionaceptar: Date | null;
  justificacionaceptacionriesgo: string | null;
  fechajustificacionaceptacionriesgo: Date | null;
  fechaaprobacionaceptacionporcalidad: Date | null;
  fecharechazoaceptacionporcalidad: Date | null;
};

/** Clears all five acceptance columns when `mitigacion !== "Aceptar"` (`Riesgo.cls:5175`). */
export function limpiarCamposAceptacionSiNoAceptar(
  mitigacion: string | null | undefined,
  actuales: CamposAceptacion,
): CamposAceptacion {
  if (normalizar(mitigacion) !== "aceptar") {
    return {
      fechamitigacionaceptar: null,
      justificacionaceptacionriesgo: null,
      fechajustificacionaceptacionriesgo: null,
      fechaaprobacionaceptacionporcalidad: null,
      fecharechazoaceptacionporcalidad: null,
    };
  }
  return actuales;
}

/** Validates optional priority (`#254`): empty/null is allowed; non-empty & changed must be in `1..N` and unused. */
export function validarPriorizacionOpcional(entrada: {
  priorizacion: number | null | undefined;
  priorizacionAnterior: number | null | undefined;
  totalNoRetirados: number;
  esCreacion: boolean;
  priorizacionesUsadasPorOtros: readonly number[];
}): string | null {
  const { priorizacion, priorizacionAnterior, totalNoRetirados, esCreacion } = entrada;
  if (priorizacion == null) return null;
  if (!esCreacion && priorizacion === priorizacionAnterior) return null;

  if (!Number.isInteger(priorizacion) || priorizacion < 1) {
    return "La priorización debe ser un número entero positivo.";
  }

  const limite = esCreacion ? totalNoRetirados + 1 : Math.max(1, totalNoRetirados);
  if (priorizacion > limite) {
    return `La priorización debe estar comprendida entre 1 y ${limite}.`;
  }

  if (entrada.priorizacionesUsadasPorOtros.includes(priorizacion)) {
    return `La priorización ${priorizacion} ya está asignada a otro riesgo de esta edición.`;
  }

  return null;
}

export type EntradaValidacionRiesgo = {
  esCreacion: boolean;
  esTecnico: boolean;
  requiereRiesgoDeBiblioteca: boolean;
  idRiesgoActual: number | null;
  descripcion: string | null | undefined;
  causaRaiz: string | null | undefined;
  fechaDetectado: string | null | undefined;
  hoyIso: string;
  entidadDetecta: string | null | undefined;
  detectadoPor: string | null | undefined;
  entidadDetectaAnterior?: string | null;
  detectadoPorAnterior?: string | null;
  descripcionAnterior?: string | null;
  causaRaizAnterior?: string | null;
  responsablesAutorizados: readonly string[];
  suministradoresEdicion: readonly string[];
  plazo: string | null | undefined;
  coste: string | null | undefined;
  calidad: string | null | undefined;
  vulnerabilidad: string | null | undefined;
  mitigacion: string | null | undefined;
  origen: string | null | undefined;
  codRiesgoBiblioteca: string | null | undefined;
  itemBiblioteca: { codigo: string; descripcion: string } | null;
  idRiesgoPrincipal: number | null | undefined;
  riesgosMismaEdicionIds: ReadonlySet<number>;
  padrePorId: ReadonlyMap<number, number | null>;
  riesgosExistentesEdicion: readonly {
    idRiesgo: number;
    descripcion: string | null;
    causaRaiz: string | null;
  }[];
  ofertasNoTrasladadas: readonly {
    descripcion: string | null;
    causaRaiz: string | null;
  }[];
  matrizValoracion: readonly MatrizValoracionItem[];
  priorizacion: number | null | undefined;
  priorizacionAnterior: number | null | undefined;
  totalNoRetirados: number;
  priorizacionesUsadasPorOtros: readonly number[];
};

export type ResultadoValidacionRiesgo = {
  ok: boolean;
  errores: string[];
  estadoHttp: 400 | 403 | 409 | null;
  descripcionResuelta: string;
  impactoGlobal: string | null;
  valoracion: string | null;
};

/** Full domain validation for risk creation and editing (`Riesgo.cls:4689-4930`). */
export function validarRiesgo(entrada: EntradaValidacionRiesgo): ResultadoValidacionRiesgo {
  const errores: string[] = [];
  let prohibidoTecnicoOferta = false;
  let conflictoDuplicado = false;

  const esRetip = esCodigoRetipificacion(entrada.codRiesgoBiblioteca);
  let descripcionResuelta = (entrada.descripcion ?? "").trim();

  if (entrada.requiereRiesgoDeBiblioteca) {
    const cod = (entrada.codRiesgoBiblioteca ?? "").trim();
    if (!cod) {
      errores.push("Debe seleccionar un riesgo de la biblioteca.");
    } else if (!esRetip && !entrada.itemBiblioteca) {
      errores.push("El código de riesgo de biblioteca seleccionado no existe en el catálogo.");
    } else if (!esRetip && entrada.itemBiblioteca) {
      // Normal library items lock description to the library item's description.
      descripcionResuelta = entrada.itemBiblioteca.descripcion.trim();
    }

    if (!(entrada.causaRaiz ?? "").trim()) {
      errores.push(
        "La causa raíz es obligatoria cuando el proyecto requiere riesgo de biblioteca.",
      );
    }
  }

  if (!descripcionResuelta) {
    errores.push("La descripción del riesgo es obligatoria.");
  }

  const fecha = (entrada.fechaDetectado ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    errores.push("La fecha de detección es obligatoria y debe tener formato AAAA-MM-DD.");
  } else if (fecha > entrada.hoyIso) {
    errores.push("La fecha de detección no puede ser posterior a la fecha actual.");
  }

  const entidad = (entrada.entidadDetecta ?? "").trim();
  const detectado = (entrada.detectadoPor ?? "").trim();
  if (!entidad || !ENTIDADES_VALIDAS.has(entidad)) {
    errores.push("La entidad que detecta debe ser «Persona» o «Empresa».");
  }
  if (!detectado) {
    errores.push("Debe indicar quién detecta el riesgo.");
  } else if (entidad === "Persona" || entidad === "Empresa") {
    const sinCambioLegacy =
      !entrada.esCreacion &&
      mismoTextoNormalizado(entidad, entrada.entidadDetectaAnterior) &&
      mismoTextoNormalizado(detectado, entrada.detectadoPorAnterior);

    if (!sinCambioLegacy) {
      const lista =
        entidad === "Persona" ? entrada.responsablesAutorizados : entrada.suministradoresEdicion;
      const coincide = lista.some((opcion) => mismoTextoNormalizado(opcion, detectado));
      if (!coincide) {
        errores.push(
          entidad === "Persona"
            ? "La persona que detecta el riesgo debe figurar entre los responsables autorizados del proyecto."
            : "La empresa que detecta el riesgo debe figurar entre los suministradores de la edición activa.",
        );
      }
    }
  }

  const plazo = (entrada.plazo ?? "").trim();
  const coste = (entrada.coste ?? "").trim();
  const calidad = (entrada.calidad ?? "").trim();
  const vulnerabilidad = (entrada.vulnerabilidad ?? "").trim();

  if (!plazo || !NIVELES_VALIDOS.has(plazo)) {
    errores.push("El impacto en plazo es obligatorio.");
  }
  if (!coste || !NIVELES_VALIDOS.has(coste)) {
    errores.push("El impacto en coste es obligatorio.");
  }
  if (!calidad || !NIVELES_VALIDOS.has(calidad)) {
    errores.push("El impacto en calidad es obligatorio.");
  }
  if (!vulnerabilidad || !NIVELES_VALIDOS.has(vulnerabilidad)) {
    errores.push("La vulnerabilidad es obligatoria.");
  }

  const mitigacion = (entrada.mitigacion ?? "").trim();
  if (!mitigacion) {
    errores.push("La estrategia de mitigación es obligatoria.");
  } else if (!ESTRATEGIAS_MITIGACION.some((e) => e.valor === mitigacion)) {
    errores.push("La estrategia de mitigación debe ser Aceptar, Evitar, Reducir o Transferir.");
  }

  const origen = (entrada.origen ?? "").trim();
  if (!origen || !ORIGENES_VALIDOS.has(origen)) {
    errores.push("El origen debe ser Oferta, UTE, Ejecución, Suministrador o Pedido.");
  } else if (entrada.esCreacion && entrada.esTecnico && origen === "Oferta") {
    prohibidoTecnicoOferta = true;
    errores.push(
      "Los riesgos con origen «Oferta» solo pueden ser registrados por Calidad desde los riesgos de oferta.",
    );
  }

  // Principal risk validation: same edition, not self, no ancestor cycle (max 100 hops).
  if (entrada.idRiesgoPrincipal != null) {
    if (entrada.idRiesgoActual != null && entrada.idRiesgoPrincipal === entrada.idRiesgoActual) {
      errores.push("Un riesgo no puede ser su propio riesgo principal.");
    } else if (!entrada.riesgosMismaEdicionIds.has(entrada.idRiesgoPrincipal)) {
      errores.push("El riesgo principal debe pertenecer a la misma edición activa.");
    } else if (
      detectarCicloRiesgoPrincipal(
        entrada.idRiesgoActual,
        entrada.idRiesgoPrincipal,
        entrada.padrePorId,
      )
    ) {
      errores.push(
        "No se puede elegir como riesgo principal uno de sus propios riesgos secundarios (ciclo detectado).",
      );
    }
  }

  // Uniqueness checks against edition risks and untransferred offer risks.
  const causaTrim = (entrada.causaRaiz ?? "").trim();
  if (descripcionResuelta) {
    // An edited risk is only compared again when its text changes (`Riesgo.cls:4858`, `:4883`).
    const cambiaTexto =
      entrada.esCreacion ||
      (entrada.descripcionAnterior ?? "").trim() !== descripcionResuelta ||
      (entrada.requiereRiesgoDeBiblioteca &&
        (entrada.causaRaizAnterior ?? "").trim() !== causaTrim);
    const otrosRiesgos = entrada.riesgosExistentesEdicion.filter(
      (r) => cambiaTexto && r.idRiesgo !== entrada.idRiesgoActual,
    );

    if (entrada.requiereRiesgoDeBiblioteca) {
      if (causaTrim) {
        const dupOferta = entrada.ofertasNoTrasladadas.some(
          (o) =>
            mismoTextoNormalizado(o.descripcion, descripcionResuelta) &&
            mismoTextoNormalizado(o.causaRaiz, causaTrim),
        );
        if (dupOferta) {
          conflictoDuplicado = true;
          errores.push(
            "La descripción y la causa raíz coinciden con un riesgo de oferta no trasladado.",
          );
        }
        const dupEdicion = otrosRiesgos.some(
          (r) =>
            mismoTextoNormalizado(r.descripcion, descripcionResuelta) &&
            mismoTextoNormalizado(r.causaRaiz, causaTrim),
        );
        if (dupEdicion) {
          conflictoDuplicado = true;
          errores.push(
            "Ya existe otro riesgo en esta edición con la misma descripción y causa raíz.",
          );
        }
      }
    } else {
      const dupOferta =
        cambiaTexto &&
        entrada.ofertasNoTrasladadas.some((o) =>
          mismoTextoNormalizado(o.descripcion, descripcionResuelta),
        );
      if (dupOferta) {
        conflictoDuplicado = true;
        errores.push("La descripción coincide con un riesgo de oferta no trasladado.");
      }
      const dupEdicion = otrosRiesgos.some((r) =>
        mismoTextoNormalizado(r.descripcion, descripcionResuelta),
      );
      if (dupEdicion) {
        conflictoDuplicado = true;
        errores.push("Ya existe otro riesgo en esta edición con la misma descripción.");
      }
    }
  }

  const errorPrio = validarPriorizacionOpcional({
    priorizacion: entrada.priorizacion,
    priorizacionAnterior: entrada.priorizacionAnterior,
    totalNoRetirados: entrada.totalNoRetirados,
    esCreacion: entrada.esCreacion,
    priorizacionesUsadasPorOtros: entrada.priorizacionesUsadasPorOtros,
  });
  if (errorPrio) errores.push(errorPrio);

  const impactoGlobal = calcularImpactoGlobal(plazo, calidad, coste);
  const valoracion =
    impactoGlobal && vulnerabilidad
      ? buscarValoracionEnMatriz(impactoGlobal, vulnerabilidad, entrada.matrizValoracion)
      : null;

  if (impactoGlobal && vulnerabilidad && !valoracion) {
    errores.push(
      `No se ha encontrado valoración en la matriz para impacto «${impactoGlobal}» y vulnerabilidad «${vulnerabilidad}».`,
    );
  }

  let estadoHttp: 400 | 403 | 409 | null = null;
  if (errores.length > 0) {
    if (prohibidoTecnicoOferta && errores.length === 1) estadoHttp = 403;
    else if (conflictoDuplicado && errores.length === 1) estadoHttp = 409;
    else estadoHttp = 400;
  }

  return {
    ok: errores.length === 0,
    errores,
    estadoHttp,
    descripcionResuelta,
    impactoGlobal,
    valoracion,
  };
}

/** Evaluates all `GR-067` risk deletion guards (`Riesgo.cls:1501` & `ValidacionEliminar`). */
export function evaluarEliminacionRiesgo(entrada: {
  esEdicionActiva: boolean;
  usuarioAutorizado: boolean;
  haNacidoEnEstaEdicion: boolean;
  provieneDeRiesgoExterno: boolean;
  tieneRiesgosSecundarios: boolean;
}): { permitido: boolean; motivo: string | null; estadoHttp: 403 | 409 | null } {
  if (!entrada.usuarioAutorizado) {
    return {
      permitido: false,
      motivo: "No tiene permisos para eliminar riesgos en esta gestión de riesgo.",
      estadoHttp: 403,
    };
  }
  if (!entrada.esEdicionActiva) {
    return {
      permitido: false,
      motivo: "Solo se pueden eliminar riesgos en la edición activa sin publicar.",
      estadoHttp: 409,
    };
  }
  if (entrada.tieneRiesgosSecundarios) {
    return {
      permitido: false,
      motivo:
        "No se puede eliminar el riesgo porque tiene riesgos secundarios asociados. Desvincule antes los riesgos secundarios.",
      estadoHttp: 409,
    };
  }
  if (!entrada.haNacidoEnEstaEdicion) {
    return {
      permitido: false,
      motivo:
        "Solo se pueden eliminar riesgos creados en esta edición activa; este riesgo procede de una edición anterior.",
      estadoHttp: 409,
    };
  }
  if (entrada.provieneDeRiesgoExterno) {
    return {
      permitido: false,
      motivo:
        "No se puede eliminar directamente un riesgo procedente de riesgos de oferta; gestiónelo desde Datos del proyecto.",
      estadoHttp: 409,
    };
  }
  return { permitido: true, motivo: null, estadoHttp: null };
}

/**
 * Automatic next-publication max date (`GR-153`, `Funciones Generales.bas:9354`):
 * - Skipped (`null`) if `fechaCierre` is set.
 * - No published edition yet: `d = fechaRegistroInicial + 7d`; if `hoyIso > d` then `hoyIso + 7d` else `d`.
 * - Has published edition (`fechaUltimaPublicacion`): minimum of non-empty dates among
 *   `fechaUltimaPublicacion + 3 months`, `fechaPrevistaCierre + 15 days`, and `fechaUltimoCambio + 7 days`.
 */
export function calcularFechaMaxProximaPublicacion(entrada: {
  fechaCierre: string | null | undefined;
  fechaRegistroInicial: string | null | undefined;
  fechaUltimaPublicacion: string | null | undefined;
  fechaPrevistaCierre: string | null | undefined;
  fechaUltimoCambio: string | null | undefined;
  hoyIso: string;
}): string | null {
  if (entrada.fechaCierre?.trim()) return null;

  const ultimaPub = entrada.fechaUltimaPublicacion?.trim() || null;
  if (!ultimaPub) {
    const registro = entrada.fechaRegistroInicial?.trim() || entrada.hoyIso;
    const limiteInicial = sumarDiasIso(registro, 7);
    return entrada.hoyIso > limiteInicial ? sumarDiasIso(entrada.hoyIso, 7) : limiteInicial;
  }

  const candidatas: string[] = [sumarMesesIso(ultimaPub, 3)];
  const cierrePrevisto = entrada.fechaPrevistaCierre?.trim();
  if (cierrePrevisto) {
    candidatas.push(sumarDiasIso(cierrePrevisto, 15));
  }
  const ultimoCambio = entrada.fechaUltimoCambio?.trim();
  if (ultimoCambio) {
    candidatas.push(sumarDiasIso(ultimoCambio, 7));
  }

  candidatas.sort();
  return candidatas[0] ?? null;
}

const ESTADOS_NO_GUARDABLES: Partial<Record<EstadoRiesgo, string>> = {
  AceptadoSinJustificar: "Se ha marcado como aceptado y no se ha justificado.",
  AceptadoSinVisar: "Se ha marcado como aceptado y no lo ha visado Calidad.",
  AceptadoRechazado: "Se ha marcado como aceptado y lo ha rechazado Calidad.",
  RetiradoSinJustificar: "Se ha marcado como retirado y no se ha justificado.",
  RetiradoSinVisar: "Se ha marcado como retirado y no lo ha visado Calidad.",
  RetiradoRechazado: "Se ha marcado como retirado y lo ha rechazado Calidad.",
};

/**
 * Why the risk sheet cannot save this state: acceptance and withdrawal have their own steps
 * (`Form_FormRiesgoMitigacion.cls:525`, `Riesgo.cls:4901`). `anterior` is given only when the
 * strategy changes to "Aceptar".
 */
export function motivoEstadoNoGuardable(
  estado: EstadoRiesgo,
  anterior?: string | null,
): string | null {
  if (anterior === "Incompleto") {
    return "Se han de grabar primero los datos antes de aceptar el riesgo.";
  }
  if (anterior?.startsWith("Retirado")) return "El riesgo está en fase de ser retirado.";
  if (anterior === "Materializado") return "El riesgo está materializado.";
  return ESTADOS_NO_GUARDABLES[estado] ?? null;
}
