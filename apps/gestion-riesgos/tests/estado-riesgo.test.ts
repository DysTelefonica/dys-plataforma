import { describe, expect, it } from "vitest";
import {
  type AccionPlan,
  calcularEstadoRiesgo,
  type DatosEstadoRiesgo,
} from "../src/server/estado-riesgo.js";

const DIA = new Date(2026, 11, 20);

const completo: DatosEstadoRiesgo = {
  descripcion: "Retraso en una entrega",
  fechadetectado: DIA,
  entidaddetecta: "Persona",
  detectadopor: "Persona Prueba01",
  plazo: "Medio",
  coste: "Medio",
  calidad: "Medio",
  impactoglobal: "Alto",
  vulnerabilidad: "Medio",
  valoracion: "Alto",
  mitigacion: "Reducir",
};
const aceptado = { ...completo, mitigacion: "Aceptar", justificacionaceptacionriesgo: "Asumible" };
const retirado = { ...completo, fecharetirado: DIA, justificacionretiroriesgo: "Ya no aplica" };

const accion = (fechas: Partial<AccionPlan> = {}): AccionPlan => ({
  fechainicio: null,
  fechafinprevista: null,
  fechafinreal: null,
  ...fechas,
});
const FINALIZADA = accion({ fechainicio: DIA, fechafinprevista: DIA, fechafinreal: DIA });
const INICIADA = accion({ fechainicio: DIA, fechafinprevista: DIA });
const PREVISTA = accion({ fechafinprevista: DIA });

describe("calcularEstadoRiesgo (Riesgo.ESTADOCalculado) [GR-211/calcular-el-estado]", () => {
  it.each<[string, DatosEstadoRiesgo, string]>([
    ["completo y sin planes", completo, "Detectado"],
    ["aceptar sin justificar", { ...completo, mitigacion: "Aceptar" }, "AceptadoSinJustificar"],
    ["aceptar justificado", aceptado, "AceptadoSinVisar"],
    [
      "aceptación rechazada",
      { ...aceptado, fecharechazoaceptacionporcalidad: DIA },
      "AceptadoRechazado",
    ],
    [
      "aceptación aprobada, aunque conste un rechazo",
      {
        ...aceptado,
        fechaaprobacionaceptacionporcalidad: DIA,
        fecharechazoaceptacionporcalidad: DIA,
      },
      "Aceptado",
    ],
    ["retirado sin justificar", { ...completo, fecharetirado: DIA }, "RetiradoSinJustificar"],
    ["retirado justificado", retirado, "RetiradoSinVisar"],
    ["retirada rechazada", { ...retirado, fecharechazoretiroporcalidad: DIA }, "RetiradoRechazado"],
    [
      "retirada aprobada, aunque conste un rechazo",
      { ...retirado, fechaaprobacionretiroporcalidad: DIA, fecharechazoretiroporcalidad: DIA },
      "Retirado",
    ],
    ["materializado", { ...completo, fechamaterializado: DIA }, "Materializado"],
    [
      "aceptar gana a retirado, materializado e incompleto",
      { mitigacion: "Aceptar", fecharetirado: DIA, fechamaterializado: DIA },
      "AceptadoSinJustificar",
    ],
    [
      "retirado gana a materializado e incompleto",
      { fecharetirado: DIA, fechamaterializado: DIA },
      "RetiradoSinJustificar",
    ],
    ["materializado gana a incompleto", { fechamaterializado: DIA }, "Materializado"],
  ])("%s", (_caso, riesgo, esperado) => {
    expect(calcularEstadoRiesgo(riesgo)).toBe(esperado);
  });

  it.each(Object.keys(completo) as (keyof DatosEstadoRiesgo)[])(
    "es Incompleto si falta %s, también en la última edición de un proyecto cerrado",
    (campo) => {
      const riesgo = { ...completo, [campo]: null };
      expect(calcularEstadoRiesgo(riesgo)).toBe("Incompleto");
      expect(calcularEstadoRiesgo(riesgo, [[INICIADA]], true)).toBe("Incompleto");
    },
  );

  it("solo es Cerrado en la última edición de un proyecto cerrado, y gana a los planes", () => {
    expect(calcularEstadoRiesgo(completo, [[INICIADA]], true)).toBe("Cerrado");
    expect(calcularEstadoRiesgo({ ...completo, fechamaterializado: DIA }, [], true)).toBe(
      "Materializado",
    );
  });

  it.each<[string, AccionPlan[][], string]>([
    ["todos los planes finalizados", [[FINALIZADA], [FINALIZADA]], "Detectado"],
    ["un plan con una acción iniciada sin terminar", [[FINALIZADA, INICIADA]], "Activo"],
    ["un plan con una acción terminada y otra solo prevista", [[FINALIZADA, PREVISTA]], "Activo"],
    ["activo gana a planificado", [[PREVISTA], [INICIADA]], "Activo"],
    ["finalizado y planificado", [[FINALIZADA], [PREVISTA]], "Planificado"],
    ["finalizado y definido", [[FINALIZADA], [accion()]], "Detectado"],
    ["un plan sin acciones", [[]], "Detectado"],
  ])("%s", (_caso, planes, esperado) => {
    expect(calcularEstadoRiesgo(completo, planes)).toBe(esperado);
  });
});
