import { describe, expect, it } from "vitest";
import type { AccionPlan } from "../src/server/estado-riesgo.js";
import {
  type EntradaPublicabilidadRiesgo,
  evaluarPublicabilidadRiesgo,
} from "../src/server/publicabilidad-riesgo.js";

const DIA = new Date(2026, 11, 20);
const ABIERTA: AccionPlan = { fechainicio: DIA, fechafinprevista: DIA, fechafinreal: null };
const TERMINADA: AccionPlan = { ...ABIERTA, fechafinreal: DIA };
const SIN_FECHAS: AccionPlan = { fechainicio: null, fechafinprevista: null, fechafinreal: null };

const PM_VACIO = "Tiene un plan de mitigación sin acciones.";
const PC_VACIO = "Tiene un plan de contingencia sin acciones.";
const DATOS = "Faltan datos generales en la ficha del riesgo.";
const PRIORIDAD = "No tiene priorización.";
const ACEPTACION_PENDIENTE = "La aceptación está pendiente de que Calidad la evalúe.";
const ACEPTACION_RECHAZADA = "Calidad ha rechazado la aceptación del riesgo.";
const RETIRADA_PENDIENTE = "La retirada está pendiente de que Calidad la evalúe.";
const RETIRADA_RECHAZADA = "Calidad ha rechazado la retirada del riesgo.";
const RETIPIFICAR = "Está pendiente de retipificar con un código de la biblioteca.";
const MAT_PM = "Está materializado y ningún plan de mitigación tiene acciones abiertas.";
const MAT_PC = "Está materializado y ningún plan de contingencia tiene acciones abiertas.";
const MAT_ASOCIADO =
  "Está materializado y su plan de contingencia asociado no existe o es de otro riesgo.";
const ALTO_PM = "Es alto o muy alto y ningún plan de mitigación tiene acciones abiertas.";
const ALTO_PC_SIN = "Es alto o muy alto y no tiene ningún plan de contingencia definido.";
const ALTO_PC_FIN = "Es alto o muy alto y todos sus planes de contingencia están finalizados.";
const BAJO_SIN = "No tiene ningún plan de mitigación definido.";
const BAJO_FIN = "Todos sus planes de mitigación están finalizados.";

type Cambios = Partial<Omit<EntradaPublicabilidadRiesgo, "riesgo">> &
  Partial<EntradaPublicabilidadRiesgo["riesgo"]>;

/** Publishable low risk with one open mitigation action, plus the changes of each case. */
function motivos(cambios: Cambios): string[] {
  const {
    edicionActiva = true,
    esUltimaEdicion = false,
    requiereBiblioteca = true,
    planesMitigacion = [[ABIERTA]],
    planesContingencia = [],
    planAsociadoInvalido = false,
    ...riesgo
  } = cambios;
  const resultado = evaluarPublicabilidadRiesgo({
    edicionActiva,
    esUltimaEdicion,
    requiereBiblioteca,
    planesMitigacion,
    planesContingencia,
    planAsociadoInvalido,
    riesgo: {
      estado: "Detectado",
      priorizacion: 1,
      codriesgobiblioteca: "BIB-001",
      valoracion: "Bajo",
      ...riesgo,
    },
  });
  expect(resultado.incompleto).toBe(resultado.motivos.length > 0);
  return resultado.motivos;
}

const MATERIALIZADO = { estado: "Materializado", fechamaterializado: DIA };
const TODO_MAL: Cambios = {
  estado: "Incompleto",
  priorizacion: null,
  codriesgobiblioteca: "R-PR-30",
  fechamaterializado: DIA,
  planesMitigacion: [[]],
  planesContingencia: [[]],
  planAsociadoInvalido: true,
};

describe("evaluarPublicabilidadRiesgo (PublicabilidadRiesgo.bas)", () => {
  it.each<[string, Cambios, string[]]>([
    ["riesgo bajo correcto", {}, []],
    ["plan de mitigación sin acciones", { planesMitigacion: [[ABIERTA], []] }, [PM_VACIO]],
    ["plan de contingencia sin acciones", { planesContingencia: [[]] }, [PC_VACIO]],
    ["estado guardado Incompleto", { estado: "Incompleto" }, [DATOS]],
    ["sin priorización", { priorizacion: null }, [PRIORIDAD]],
    ["prioridad cero", { priorizacion: 0 }, []],
    ["aceptación sin justificar", { estado: "AceptadoSinJustificar" }, [ACEPTACION_PENDIENTE]],
    ["aceptación sin visar", { estado: "AceptadoSinVisar" }, [ACEPTACION_PENDIENTE]],
    [
      "aceptación rechazada",
      { estado: "AceptadoRechazado", fecharechazoaceptacionporcalidad: DIA },
      [ACEPTACION_RECHAZADA],
    ],
    [
      "retirada pendiente, sin exigir priorización",
      { estado: "RetiradoSinVisar", priorizacion: null },
      [RETIRADA_PENDIENTE],
    ],
    [
      "retirada rechazada",
      { estado: "RetiradoRechazado", fecharechazoretiroporcalidad: DIA },
      [RETIRADA_RECHAZADA],
    ],
    ["pendiente de retipificar", { codriesgobiblioteca: "R-PR-30" }, [RETIPIFICAR]],
    [
      "retipificar no aplica si el proyecto no usa biblioteca",
      { codriesgobiblioteca: "R-PR-30", requiereBiblioteca: false },
      [],
    ],
    [
      "materializado con ambos planes vivos",
      { ...MATERIALIZADO, planesContingencia: [[ABIERTA]] },
      [],
    ],
    [
      "materializado sin acciones abiertas",
      { ...MATERIALIZADO, planesMitigacion: [[TERMINADA]], planesContingencia: [[SIN_FECHAS]] },
      [MAT_PM, MAT_PC],
    ],
    [
      "materializado con el plan asociado de otro riesgo",
      { ...MATERIALIZADO, planesContingencia: [[ABIERTA]], planAsociadoInvalido: true },
      [MAT_ASOCIADO],
    ],
    ["el plan asociado no cuenta si no está materializado", { planAsociadoInvalido: true }, []],
    ["alto con planes", { valoracion: "Alto", planesContingencia: [[SIN_FECHAS]] }, []],
    [
      "muy alto sin planes",
      { valoracion: "Muy Alto", planesMitigacion: [] },
      [ALTO_PM, ALTO_PC_SIN],
    ],
    [
      "alto con la contingencia finalizada",
      { valoracion: "Alto", planesContingencia: [[TERMINADA]] },
      [ALTO_PC_FIN],
    ],
    ["bajo sin planes", { planesMitigacion: [] }, [BAJO_SIN]],
    ["bajo con todos finalizados", { planesMitigacion: [[TERMINADA], [TERMINADA]] }, [BAJO_FIN]],
    ["bajo con uno sin finalizar", { planesMitigacion: [[TERMINADA], [SIN_FECHAS]] }, []],
    [
      "varios motivos, en el orden del Access",
      TODO_MAL,
      [PM_VACIO, PC_VACIO, DATOS, PRIORIDAD, RETIPIFICAR, MAT_PM, MAT_PC, MAT_ASOCIADO],
    ],
    [
      "última edición: caen planes, acciones y prioridad, y nada más",
      { ...TODO_MAL, esUltimaEdicion: true },
      [DATOS, RETIPIFICAR, MAT_ASOCIADO],
    ],
    [
      "última edición: un alto y un bajo sin planes",
      { valoracion: "Alto", planesMitigacion: [], esUltimaEdicion: true },
      [],
    ],
    ["edición no activa", { ...TODO_MAL, edicionActiva: false }, []],
    ["aceptado: solo la prioridad", { ...TODO_MAL, estado: "Aceptado" }, [PRIORIDAD]],
    [
      "aceptado en la última edición",
      { ...TODO_MAL, estado: "Aceptado", esUltimaEdicion: true },
      [],
    ],
    ["retirado: sin comprobaciones", { ...TODO_MAL, estado: "Retirado" }, []],
    ["sin estado, se calcula", { estado: null }, [DATOS]],
    ["estado desconocido, se calcula", { estado: "Abierto" }, [DATOS]],
    [
      "estado desconocido de un riesgo aceptado por Calidad",
      {
        ...TODO_MAL,
        estado: "Abierto",
        mitigacion: "Aceptar",
        justificacionaceptacionriesgo: "Asumible",
        fechaaprobacionaceptacionporcalidad: DIA,
      },
      [PRIORIDAD],
    ],
  ])("%s", (_caso, cambios, esperado) => {
    expect(motivos(cambios)).toEqual(esperado);
  });
});
