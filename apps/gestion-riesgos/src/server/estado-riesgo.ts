import type { Selectable } from "kysely";
import type { Database } from "./db.js";

type RiesgoFila = Selectable<Database["gestion_riesgos_legacy.tbriesgos"]>;
type AccionFila = Selectable<Database["gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle"]>;

/** Risk states exactly as the legacy stores them (`Funciones Generales.bas:7160`). */
export const ESTADOS_RIESGO = [
  "Detectado",
  "Planificado",
  "Activo",
  "Materializado",
  "AceptadoSinJustificar",
  "AceptadoSinVisar",
  "AceptadoRechazado",
  "Aceptado",
  "RetiradoSinJustificar",
  "RetiradoSinVisar",
  "RetiradoRechazado",
  "Retirado",
  "Cerrado",
  "Incompleto",
] as const;
export type EstadoRiesgo = (typeof ESTADOS_RIESGO)[number];

const CAMPOS_OBLIGATORIOS = [
  "plazo",
  "coste",
  "calidad",
  "impactoglobal",
  "valoracion",
  "vulnerabilidad",
  "mitigacion",
  "fechadetectado",
  "entidaddetecta",
  "detectadopor",
  "descripcion",
] as const;

/** Risk columns the state depends on; a missing one counts as empty. */
export type DatosEstadoRiesgo = Partial<
  Pick<
    RiesgoFila,
    | (typeof CAMPOS_OBLIGATORIOS)[number]
    | "justificacionaceptacionriesgo"
    | "fechaaprobacionaceptacionporcalidad"
    | "fecharechazoaceptacionporcalidad"
    | "fecharetirado"
    | "justificacionretiroriesgo"
    | "fechaaprobacionretiroporcalidad"
    | "fecharechazoretiroporcalidad"
    | "fechamaterializado"
  >
>;

export type AccionPlan = Pick<AccionFila, "fechainicio" | "fechafinprevista" | "fechafinreal">;

/**
 * State of a mitigation plan from its actions (`PM.cls:227`). `null` covers "Definido" and
 * "SinAcciones", which do not affect the risk.
 */
function estadoPlan(
  acciones: readonly AccionPlan[],
): "Finalizado" | "Activo" | "Planificado" | null {
  if (acciones.length > 0 && acciones.every((a) => a.fechafinreal != null)) return "Finalizado";
  if (acciones.some((a) => a.fechainicio != null)) return "Activo";
  if (acciones.some((a) => a.fechafinprevista != null)) return "Planificado";
  return null;
}

/**
 * Risk state with the precedence of `Riesgo.ESTADOCalculado` (`Riesgo.cls:683`).
 * `planesMitigacion` holds the actions of each mitigation plan. The last flag is true only for the
 * last published edition of a project with a closing date.
 */
export function calcularEstadoRiesgo(
  riesgo: DatosEstadoRiesgo,
  planesMitigacion: readonly (readonly AccionPlan[])[] = [],
  esUltimaEdicionDeProyectoCerrado = false,
): EstadoRiesgo {
  // Access compares text ignoring case.
  if (riesgo.mitigacion?.trim().toLowerCase() === "aceptar") {
    if (!riesgo.justificacionaceptacionriesgo) return "AceptadoSinJustificar";
    if (riesgo.fechaaprobacionaceptacionporcalidad) return "Aceptado";
    return riesgo.fecharechazoaceptacionporcalidad ? "AceptadoRechazado" : "AceptadoSinVisar";
  }
  if (riesgo.fecharetirado) {
    if (!riesgo.justificacionretiroriesgo) return "RetiradoSinJustificar";
    if (riesgo.fechaaprobacionretiroporcalidad) return "Retirado";
    return riesgo.fecharechazoretiroporcalidad ? "RetiradoRechazado" : "RetiradoSinVisar";
  }
  if (riesgo.fechamaterializado) return "Materializado";
  if (CAMPOS_OBLIGATORIOS.some((campo) => !riesgo[campo])) return "Incompleto";
  if (esUltimaEdicionDeProyectoCerrado) return "Cerrado";

  // Finished plans leave the risk as "Detectado", never "Cerrado".
  const planes = planesMitigacion.map(estadoPlan);
  if (planes.includes("Activo")) return "Activo";
  if (planes.includes("Planificado")) return "Planificado";
  return "Detectado";
}
