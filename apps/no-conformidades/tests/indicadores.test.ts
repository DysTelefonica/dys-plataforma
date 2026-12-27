import { expect, it } from "vitest";
import { descripcionIndicador, periodoDe } from "../src/server/indicadores.js";
import { consultaIndicadoresSchema } from "../src/shared/indicadores.js";

it.each([
  ["el primer semestre", { anio: 2020, semestre: 1 }, "2020-01-01", "2020-06-30"],
  ["el segundo", { anio: 2020, semestre: 2 }, "2020-07-01", "2020-12-31"],
] as const)("%s, de su primer día al último", (_caso, consulta, desde, hasta) => {
  expect(periodoDe(consulta, "2026-03-15")).toEqual({ ...consulta, desde, hasta });
});

it("sin indicarlos, el año y el semestre de hoy", () => {
  expect(periodoDe({}, "2026-06-30")).toMatchObject({ anio: 2026, semestre: 1 });
  expect(periodoDe({}, "2026-07-01")).toMatchObject({ anio: 2026, semestre: 2 });
  expect(periodoDe({ anio: 2025 }, "2026-07-01")).toMatchObject({ anio: 2025, semestre: 2 });
});

it("de la dirección solo se admiten un año y los semestres 1 y 2", () => {
  expect(consultaIndicadoresSchema.parse({ anio: "2020", semestre: "2" })).toEqual({
    anio: 2020,
    semestre: 2,
  });
  for (const mala of [{ semestre: "3" }, { semestre: "" }, { anio: "20" }, { otro: "1" }]) {
    expect(consultaIndicadoresSchema.safeParse(mala).success).toBe(false);
  }
});

const PERIODO = { desde: "2020-01-01", hasta: "2020-06-30" };

// GenerarInformeExcel.bas:108-147.
it.each([
  [
    "ABIERTAS",
    "Indicador: ABIERTAS EN EL PERIODO. Periodo: del 01/01/2020 al 30/06/2020. Criterio: NC no borradas cuya fecha de apertura está dentro del periodo (NC nacidas en el periodo).",
  ],
  [
    "DURANTE",
    "Indicador: ABIERTAS DURANTE EL PERIODO. Periodo: del 01/01/2020 al 30/06/2020. Criterio: NC no borradas que han estado abiertas en algún momento del periodo, aunque se hayan cerrado después: fecha de apertura igual o anterior al fin del periodo y sin fecha de cierre o con fecha de cierre igual o posterior al inicio del periodo.",
  ],
  [
    "REPLAN",
    "Indicador: REPLANIFICADAS. Periodo: del 01/01/2020 al 30/06/2020. Criterio: NC no borradas con al menos una replanificación que aumenta la fecha máxima global de sus tareas (aumento de fecha general) y cuya fecha de reprogramación está dentro del periodo. Cada NC cuenta una sola vez, aunque tenga varias replanificaciones en el periodo.",
  ],
  [
    "RIESGO",
    "Indicador: CON RIESGO ASOCIADO. Periodo: del 01/01/2020 al 30/06/2020. Criterio: NC no borradas cuya última decisión de riesgo asociado está dentro del periodo.",
  ],
] as const)("%s se describe con el texto del Access", (clave, texto) => {
  expect(descripcionIndicador(clave, PERIODO)).toBe(texto);
});
