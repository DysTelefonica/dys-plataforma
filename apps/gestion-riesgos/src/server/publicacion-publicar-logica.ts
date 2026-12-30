/**
 * Pure domain logic for Phase 5B (`GR-115` "Publicar": Calidad executes the publication of an edition).
 * Reproduces the legacy publication guards and derived values:
 * - `modPublicacionCalidadUltimaEdicion.bas:27-28, 365-368`: edition last-publication mark guard.
 * - `Funciones Generales.bas:5330-5348`: non-publicable edition message.
 * - `Edicion.cls:2954-3021`: edition sign-off validation (`MotivoNoOK`).
 * - `Riesgo.cls:700-795` + `Funciones Generales.bas:7160`: calculated risk state text (`ESTADOCalculadoTexto`).
 * - `Edicion.cls:3078-3132`: next publication maximum date and report filename (`InformeRiesgoHTML.bas:1525-1565`).
 */

import { calcularEstadoPlan, type FechasAccionResumen } from "./planes-logica.js";
import { esSi } from "./publicabilidad.js";
import { sumarDiasIso, sumarMesesIso } from "./riesgos-logica.js";

/** `modPublicacionCalidadUltimaEdicion.bas:27-28` (`PUBCAL_MARCA_CAMBIADA`). */
export const MENSAJE_MARCA_ULTIMA_CAMBIADA =
  "La marca de última publicación de la edición ha cambiado mientras la pantalla estaba abierta. Cierre y vuelva a abrir la pantalla antes de publicar.";

/** `Funciones Generales.bas:5344`. */
export const MENSAJE_EDICION_NO_PUBLICABLE = "La Edición no es publicable";

/** `InformeRiesgoHTML.bas:1548-1551` (`GetURLInformeEdicionHTML`). */
export const MENSAJE_FALTA_CODIGO_DOCUMENTO =
  "No se sabe el código del documento del proyecto al que pertenece el informe";

/** Legacy boolean is stored as `-1` (`Sí`) / `0` (`No`) in `tbproyectosediciones.propuestaesultimaedicion`. */
export function esModoCierre(propuestaEsUltimaEdicion: number | null | undefined): boolean {
  return propuestaEsUltimaEdicion === -1;
}

/** Refuses when the edition's stored last-publication mark differs from the one loaded by the screen. */
export function validarMarcaUltimaEdicion(entrada: {
  marcaCargada: boolean;
  marcaActual: boolean;
}): string | null {
  return entrada.marcaCargada === entrada.marcaActual ? null : MENSAJE_MARCA_ULTIMA_CAMBIADA;
}

function normalizar(valor: string | null | undefined): string {
  return (valor ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Reproduces `Edicion.MotivoNoOK` (`Edicion.cls:2954-3021`) checks relevant to publishing an existing edition.
 * Authorization (`UsuarioConectadoAutorizado`) is enforced by the web route (Calidad/Admin only).
 */
export function motivoEdicionNoRegistrable(entrada: {
  fechaEdicion: Date | string | null | undefined;
  elaborado: string | null | undefined;
  revisado: string | null | undefined;
  aprobado: string | null | undefined;
}): string | null {
  if (!esFecha(entrada.fechaEdicion)) return "Falta Fecha Edición";
  if (!entrada.elaborado?.trim()) return "Falta Elaborado";
  if (!entrada.revisado?.trim()) return "Falta Revisado";
  if (!entrada.aprobado?.trim()) return "Falta Aprobado";
  if (normalizar(entrada.elaborado) === normalizar(entrada.revisado)) {
    return "El Usuario que Elabora no puede ser el mismo que revisa";
  }
  return null;
}

function esFecha(valor: Date | string | null | undefined): boolean {
  if (valor == null) return false;
  if (valor instanceof Date) return !Number.isNaN(valor.getTime());
  return valor.trim() !== "";
}

function textoNoVacio(valor: string | null | undefined): boolean {
  return (valor ?? "").trim() !== "";
}

export type EstadoRiesgoCalculadoTexto =
  | "Aceptado"
  | "AceptadoRechazado"
  | "AceptadoSinJustificar"
  | "AceptadoSinVisar"
  | "Activo"
  | "Cerrado"
  | "Detectado"
  | "Incompleto"
  | "Materializado"
  | "Planificado"
  | "Retirado"
  | "RetiradoRechazado"
  | "RetiradoSinJustificar"
  | "RetiradoSinVisar";

export type EntradaEstadoRiesgoPublicacion = {
  mitigacion: string | null;
  justificacionaceptacionriesgo: string | null;
  fechaaprobacionaceptacionporcalidad: Date | string | null;
  fecharechazoaceptacionporcalidad: Date | string | null;
  fecharetirado: Date | string | null;
  justificacionretiroriesgo: string | null;
  fechaaprobacionretiroporcalidad: Date | string | null;
  fecharechazoretiroporcalidad: Date | string | null;
  fechamaterializado: Date | string | null;
  plazo: string | null;
  coste: string | null;
  calidad: string | null;
  impactoglobal: string | null;
  valoracion: string | null;
  vulnerabilidad: string | null;
  fechadetectado: Date | string | null;
  entidaddetecta: string | null;
  detectadopor: string | null;
  descripcion: string | null;
  proyectoFechaCierre: Date | string | null;
  idEdicion: number;
  idUltimaEdicionPublicada: number | null;
  planesPm: readonly { acciones: readonly FechasAccionResumen[] }[];
};

/**
 * Exact legacy `Riesgo.ESTADOCalculado` precedence (`Riesgo.cls:700-795`), returned as the text stored in
 * `tbriesgos.estado` (`getRiesgosEstadoCalculadoTexto`, `Funciones Generales.bas:7160-7216`).
 */
export function calcularEstadoRiesgoPublicacion(
  entrada: EntradaEstadoRiesgoPublicacion,
): EstadoRiesgoCalculadoTexto {
  if (normalizar(entrada.mitigacion) === "aceptar") {
    if (!textoNoVacio(entrada.justificacionaceptacionriesgo)) return "AceptadoSinJustificar";
    if (
      !esFecha(entrada.fechaaprobacionaceptacionporcalidad) &&
      !esFecha(entrada.fecharechazoaceptacionporcalidad)
    ) {
      return "AceptadoSinVisar";
    }
    return esFecha(entrada.fechaaprobacionaceptacionporcalidad) ? "Aceptado" : "AceptadoRechazado";
  }

  if (esFecha(entrada.fecharetirado)) {
    if (!textoNoVacio(entrada.justificacionretiroriesgo)) return "RetiradoSinJustificar";
    if (
      !esFecha(entrada.fechaaprobacionretiroporcalidad) &&
      !esFecha(entrada.fecharechazoretiroporcalidad)
    ) {
      return "RetiradoSinVisar";
    }
    return esFecha(entrada.fechaaprobacionretiroporcalidad) ? "Retirado" : "RetiradoRechazado";
  }

  if (esFecha(entrada.fechamaterializado)) return "Materializado";

  if (
    !textoNoVacio(entrada.plazo) ||
    !textoNoVacio(entrada.coste) ||
    !textoNoVacio(entrada.calidad) ||
    !textoNoVacio(entrada.impactoglobal) ||
    !textoNoVacio(entrada.valoracion) ||
    !textoNoVacio(entrada.vulnerabilidad) ||
    !textoNoVacio(entrada.mitigacion) ||
    !esFecha(entrada.fechadetectado) ||
    !textoNoVacio(entrada.entidaddetecta) ||
    !textoNoVacio(entrada.detectadopor) ||
    !textoNoVacio(entrada.descripcion)
  ) {
    return "Incompleto";
  }

  // `Riesgo.cls:743-753`: closed project marks its last published edition risks as `Cerrado`.
  if (
    esFecha(entrada.proyectoFechaCierre) &&
    entrada.idUltimaEdicionPublicada === entrada.idEdicion
  ) {
    return "Cerrado";
  }

  const planes = entrada.planesPm;
  if (planes.length === 0) return "Detectado";

  const estados = planes.map((p) => calcularEstadoPlan(p.acciones));
  if (estados.every((e) => e === "Finalizado")) return "Detectado";
  if (estados.some((e) => e === "Activo")) return "Activo";
  if (estados.some((e) => e === "Planificado")) return "Planificado";
  return "Detectado";
}

/** Resolves the highest edition with `fechapublicacion` (`Proyecto.EdicionUltimaNoActiva`, `Proyecto.cls:1675-1723`). */
export function resolverUltimaEdicionPublicada(
  ediciones: readonly {
    idedicion: number;
    edicion: number;
    fechapublicacion: Date | string | null;
  }[],
): number | null {
  const ordenadas = [...ediciones].sort(
    (a, b) => b.edicion - a.edicion || b.idedicion - a.idedicion,
  );
  for (const edicion of ordenadas) {
    if (esFecha(edicion.fechapublicacion)) return edicion.idedicion;
  }
  return null;
}

/**
 * `GenerarEdicionNuevaAPartirDeAnterior` (`Funciones Generales.bas:4037-4043`): when the project requires
 * library risks the prior edition's prioritization is copied; otherwise each edition starts with its own.
 */
export function debeCopiarPriorizacion(
  requiereriesgodebiblioteca: string | null | undefined,
): boolean {
  return esSi(requiereriesgodebiblioteca);
}

/** Reads `JPMesesAvisoEntreEdiciones` with legacy default `3` (`Variables Globales.bas:1470, 1492`). */
export function mesesAvisoEntreEdiciones(valor: string | number | null | undefined): number {
  if (typeof valor === "number") {
    return Number.isInteger(valor) && valor >= 0 ? valor : 3;
  }
  if (typeof valor !== "string" || valor.trim() === "") return 3;
  const numero = Number(valor.trim().replace(",", "."));
  return Number.isFinite(numero) && Number.isInteger(numero) && numero >= 0 ? numero : 3;
}

/** `Edicion.cls:3079`: published edition's next publication maximum date (`today + JP meses`). */
export function fechaMaximaProximaPublicacionEdicion(hoyIso: string, meses: number): string {
  return sumarMesesIso(hoyIso, meses);
}

/**
 * `CalcularFechaMaxProximaPublicacion` with edition/date (`Funciones Generales.bas:9354-9443`):
 * `min(today + JP meses, fechaPrevistaCierre + 15 days)` while the expected close date is not in the past.
 */
export function calcularFechaMaxProximaPublicacionSiguiente(entrada: {
  hoyIso: string;
  meses: number;
  fechaPrevistaCierre: string | null | undefined;
}): string {
  const fechaMaxima = sumarMesesIso(entrada.hoyIso, entrada.meses);
  const cierre = entrada.fechaPrevistaCierre?.trim();
  if (!cierre || cierre < entrada.hoyIso) return fechaMaxima;
  const limiteCierre = sumarDiasIso(cierre, 15);
  if (fechaMaxima > limiteCierre) return limiteCierre;
  return fechaMaxima;
}

/** `InformeRiesgoHTML.bas:1547-1560`: `<CodigoDocumento>-<Edicion>.html` or `<CodigoDocumento>V<EE>.html` for TdE. */
export function construirNombreArchivoInformePublicacion(entrada: {
  codigoDocumento: string | null | undefined;
  juridica: string | null | undefined;
  edicion: number;
}): { ok: boolean; nombreArchivo: string | null; error: string | null } {
  const codigo = entrada.codigoDocumento?.trim();
  if (!codigo) {
    return { ok: false, nombreArchivo: null, error: MENSAJE_FALTA_CODIGO_DOCUMENTO };
  }
  const limpio = [...codigo]
    .filter((ch) => {
      const cp = ch.charCodeAt(0);
      return cp >= 0x20 && cp !== 0x7f;
    })
    .map((ch) => ('\\/:*?"<>|'.includes(ch) ? "_" : ch))
    .join("")
    .replace(/[. ]+$/g, "");
  if (!limpio) {
    return { ok: false, nombreArchivo: null, error: MENSAJE_FALTA_CODIGO_DOCUMENTO };
  }
  const nombreArchivo =
    entrada.juridica?.trim() === "TdE"
      ? `${limpio}V${String(entrada.edicion).padStart(2, "0")}.html`
      : `${limpio}-${entrada.edicion}.html`;
  return { ok: true, nombreArchivo, error: null };
}

/** True when the action carries at least one of the three dates copied to the reverse row (`Edicion.cls:2535, 2565`). */
export function tieneAlgunaFechaAccion(accion: {
  fechainicio?: Date | string | null;
  fechafinprevista?: Date | string | null;
  fechafinreal?: Date | string | null;
}): boolean {
  return (
    esFecha(accion.fechainicio) || esFecha(accion.fechafinprevista) || esFecha(accion.fechafinreal)
  );
}

/**
 * E04-6 closing dispensation (`modPublicacionCalidadUltimaEdicion.bas:219-286`): a risk without its own
 * priority takes the priority that the same risk code had in the previous edition (when it has one).
 * Risks with their own priority are not touched, and a code missing in the previous edition inherits nothing.
 */
export function priorizacionesHeredadas(
  riesgos: readonly {
    idriesgo: number;
    codigoriesgo: string | null;
    priorizacion: number | null;
  }[],
  anteriores: readonly { codigoriesgo: string | null; priorizacion: number | null }[],
): { idriesgo: number; priorizacion: number }[] {
  const porCodigo = new Map<string, number>();
  for (const fila of anteriores) {
    const codigo = (fila.codigoriesgo ?? "").trim();
    if (!codigo || fila.priorizacion === null) continue;
    if (!porCodigo.has(codigo)) porCodigo.set(codigo, fila.priorizacion);
  }
  const heredadas: { idriesgo: number; priorizacion: number }[] = [];
  for (const riesgo of riesgos) {
    if (riesgo.priorizacion !== null) continue;
    const codigo = (riesgo.codigoriesgo ?? "").trim();
    if (!codigo) continue;
    const previa = porCodigo.get(codigo);
    if (previa === undefined) continue;
    heredadas.push({ idriesgo: riesgo.idriesgo, priorizacion: previa });
  }
  return heredadas;
}
