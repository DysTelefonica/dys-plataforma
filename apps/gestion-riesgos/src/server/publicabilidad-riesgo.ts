import type { Kysely, Selectable } from "kysely";
import type { Database } from "./db.js";
import {
  type AccionPlan,
  calcularEstadoRiesgo,
  type DatosEstadoRiesgo,
  ESTADOS_RIESGO,
} from "./estado-riesgo.js";
import { esCodigoRetipificacion } from "./riesgos-logica.js";

type RiesgoFila = Selectable<Database["gestion_riesgos_legacy.tbriesgos"]>;

export type EntradaPublicabilidadRiesgo = {
  /** Last edition of the project and not published (`Edicion.EsActivo`). */
  edicionActiva: boolean;
  /** Stored "last edition" mark: drops the plan, action and priority checks. */
  esUltimaEdicion: boolean;
  /** Flag of the project, not of the risk (`Riesgo.cls:538`). */
  requiereBiblioteca: boolean;
  riesgo: DatosEstadoRiesgo & Pick<RiesgoFila, "estado" | "priorizacion" | "codriesgobiblioteca">;
  /** Actions of each plan of the risk. */
  planesMitigacion: readonly (readonly AccionPlan[])[];
  planesContingencia: readonly (readonly AccionPlan[])[];
  /** The last materialization points to a plan that is missing or belongs to another risk. */
  planAsociadoInvalido: boolean;
};

const sinAcciones = (acciones: readonly AccionPlan[]) => acciones.length === 0;
const finalizado = (acciones: readonly AccionPlan[]) =>
  acciones.length > 0 && acciones.every((a) => a.fechafinreal != null);
const conAccionAbierta = (acciones: readonly AccionPlan[]) =>
  acciones.some((a) => a.fechafinprevista != null && a.fechafinreal == null);

/**
 * Checks that keep a risk from being published, with the order and texts of
 * `EvaluarPublicabilidadRiesgo` and `MotivoNoPublicable` (`PublicabilidadRiesgo.bas`).
 */
export function evaluarPublicabilidadRiesgo(entrada: EntradaPublicabilidadRiesgo): {
  incompleto: boolean;
  motivos: string[];
} {
  const { riesgo, planesMitigacion, planesContingencia } = entrada;
  const motivos: string[] = [];
  const exigir = (cumple: boolean, motivo: string) => {
    if (!cumple) motivos.push(motivo);
  };
  /** Plan, action and priority checks do not apply in the last edition. */
  const exigirSalvoUltima = (cumple: boolean, motivo: string) =>
    exigir(cumple || entrada.esUltimaEdicion, motivo);
  const resultado = () => ({ incompleto: motivos.length > 0, motivos });

  if (!entrada.edicionActiva) return resultado();

  // Access compares text ignoring case. An unknown state (old "Abierto" rows) is computed as if empty.
  const estado =
    ESTADOS_RIESGO.find((e) => e.toLowerCase() === riesgo.estado?.toLowerCase()) ??
    calcularEstadoRiesgo(riesgo, planesMitigacion);

  // The risk error flag drops every check of an approved withdrawal (`LineasPublicabilidadDesdeChecks`).
  if (estado === "Retirado") return resultado();
  if (estado === "Aceptado") {
    exigirSalvoUltima(riesgo.priorizacion != null, "No tiene priorización.");
    return resultado();
  }

  exigirSalvoUltima(
    !planesMitigacion.some(sinAcciones),
    "Tiene un plan de mitigación sin acciones.",
  );
  exigirSalvoUltima(
    !planesContingencia.some(sinAcciones),
    "Tiene un plan de contingencia sin acciones.",
  );
  exigir(estado !== "Incompleto", "Faltan datos generales en la ficha del riesgo.");

  const enRetirada = estado.startsWith("Retirado");
  exigirSalvoUltima(enRetirada || riesgo.priorizacion != null, "No tiene priorización.");
  exigir(
    !estado.startsWith("Aceptado"),
    riesgo.fecharechazoaceptacionporcalidad
      ? "Calidad ha rechazado la aceptación del riesgo."
      : "La aceptación está pendiente de que Calidad la evalúe.",
  );
  exigir(
    !enRetirada,
    riesgo.fecharechazoretiroporcalidad
      ? "Calidad ha rechazado la retirada del riesgo."
      : "La retirada está pendiente de que Calidad la evalúe.",
  );
  exigir(
    !(entrada.requiereBiblioteca && esCodigoRetipificacion(riesgo.codriesgobiblioteca)),
    "Está pendiente de retipificar con un código de la biblioteca.",
  );

  if (riesgo.fechamaterializado) {
    exigirSalvoUltima(
      planesMitigacion.some(conAccionAbierta),
      "Está materializado y ningún plan de mitigación tiene acciones abiertas.",
    );
    exigirSalvoUltima(
      planesContingencia.some(conAccionAbierta),
      "Está materializado y ningún plan de contingencia tiene acciones abiertas.",
    );
    exigir(
      !entrada.planAsociadoInvalido,
      "Está materializado y su plan de contingencia asociado no existe o es de otro riesgo.",
    );
  } else if (["alto", "muy alto"].includes(riesgo.valoracion?.toLowerCase() ?? "")) {
    exigirSalvoUltima(
      planesMitigacion.some(conAccionAbierta),
      "Es alto o muy alto y ningún plan de mitigación tiene acciones abiertas.",
    );
    exigirSalvoUltima(
      !planesContingencia.every(finalizado),
      planesContingencia.length === 0
        ? "Es alto o muy alto y no tiene ningún plan de contingencia definido."
        : "Es alto o muy alto y todos sus planes de contingencia están finalizados.",
    );
  } else {
    exigirSalvoUltima(
      !planesMitigacion.every(finalizado),
      planesMitigacion.length === 0
        ? "No tiene ningún plan de mitigación definido."
        : "Todos sus planes de mitigación están finalizados.",
    );
  }
  return resultado();
}

/**
 * Risk codes of a project whose last materialization (highest `id`) points to a contingency plan
 * that does not exist or belongs to another risk. The plan may come from an earlier edition of the
 * same risk (`PlanContingenciaEsDelRiesgo`).
 */
export async function cargarCodigosConPlanAsociadoInvalido(
  db: Kysely<Database>,
  idProyecto: number,
): Promise<Set<string>> {
  const ultimas = await db
    .selectFrom("gestion_riesgos_legacy.tbriesgosmaterializaciones as m")
    .leftJoin(
      "gestion_riesgos_legacy.tbriesgosplancontingenciappal as p",
      "p.idcontingencia",
      "m.idplancontingencia",
    )
    .leftJoin("gestion_riesgos_legacy.tbriesgos as r", "r.idriesgo", "p.idriesgo")
    .leftJoin("gestion_riesgos_legacy.tbproyectosediciones as e", "e.idedicion", "r.idedicion")
    .distinctOn("m.codigoriesgo")
    .select([
      "m.codigoriesgo",
      "m.idplancontingencia",
      "r.codigoriesgo as codigoDelPlan",
      "e.idproyecto as proyectoDelPlan",
    ])
    .where("m.idproyecto", "=", idProyecto)
    .orderBy("m.codigoriesgo")
    .orderBy("m.id", "desc")
    .execute();
  return new Set(
    ultimas
      .filter(
        (m) =>
          m.idplancontingencia != null &&
          (m.proyectoDelPlan !== idProyecto || m.codigoDelPlan !== m.codigoriesgo),
      )
      .map((m) => m.codigoriesgo),
  );
}
