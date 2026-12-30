import { describe, expect, it } from "vitest";
import {
  calcularEstadoAccion,
  calcularEstadoPlan,
  calcularFechasPlan,
  evaluarFichaRiesgoCompleta,
  necesitaReplanificacionAccion,
  siguienteCodigoAccion,
  siguienteCodigoPlan,
  validarAccionPlan,
  validarPriorizacionEdicion,
} from "../src/server/planes-logica.js";

describe("evaluarFichaRiesgoCompleta", () => {
  const riesgoCompleto = {
    descripcion: "Retraso en la entrega de componentes críticos",
    codigoriesgo: "R001",
    entidaddetecta: "Persona",
    fechadetectado: "2026-12-10",
    plazo: "Alto",
    coste: "Medio",
    calidad: "Bajo",
    vulnerabilidad: "Medio",
    mitigacion: "Mitigar",
  };

  it("accepts a risk with all required definition and valuation fields populated", () => {
    expect(evaluarFichaRiesgoCompleta(riesgoCompleto)).toEqual({ completa: true, faltantes: [] });
  });

  it("reports missing required fields individually", () => {
    const res = evaluarFichaRiesgoCompleta({
      ...riesgoCompleto,
      descripcion: "   ",
      fechadetectado: null,
      mitigacion: "",
    });
    expect(res.completa).toBe(false);
    expect(res.faltantes).toEqual([
      "descripción",
      "fecha de detección",
      "estrategia de mitigación",
    ]);
  });
});

describe("siguienteCodigoPlan & siguienteCodigoAccion", () => {
  it("generates PM01 / PC01 initially and increments across canonical and legacy hyphenated codes", () => {
    expect(siguienteCodigoPlan("mitigacion", [])).toBe("PM01");
    expect(siguienteCodigoPlan("contingencia", [])).toBe("PC01");
    expect(siguienteCodigoPlan("mitigacion", ["PM01", "PM-03", null])).toBe("PM04");
    expect(siguienteCodigoPlan("contingencia", ["PC-01", "PC02"])).toBe("PC03");
    expect(siguienteCodigoPlan("mitigacion", ["PC09", "OTRO"])).toBe("PM01");
  });

  it("generates AC001 initially and increments across AC/AM codes", () => {
    expect(siguienteCodigoAccion([])).toBe("AC001");
    expect(siguienteCodigoAccion(["AC001", "AC002"])).toBe("AC003");
    expect(siguienteCodigoAccion(["AM-01", "AM-04", null])).toBe("AC005");
  });
});

describe("calcularEstadoPlan, calcularFechasPlan & calcularEstadoAccion", () => {
  it("computes ESTADOCalculado transitions accurately", () => {
    expect(calcularEstadoPlan([])).toBe("SinAcciones");

    expect(
      calcularEstadoPlan([
        { fechaInicio: null, fechaFinPrevista: null, fechaFinReal: null },
        { fechaInicio: null, fechaFinPrevista: null, fechaFinReal: null },
      ]),
    ).toBe("Definido");

    expect(
      calcularEstadoPlan([
        { fechaInicio: null, fechaFinPrevista: "2027-01-15", fechaFinReal: null },
        { fechaInicio: null, fechaFinPrevista: null, fechaFinReal: null },
      ]),
    ).toBe("Planificado");

    expect(
      calcularEstadoPlan([
        { fechaInicio: "2026-12-20", fechaFinPrevista: "2027-01-15", fechaFinReal: null },
        { fechaInicio: null, fechaFinPrevista: "2027-01-20", fechaFinReal: null },
      ]),
    ).toBe("Activo");

    expect(
      calcularEstadoPlan([
        { fechaInicio: "2026-12-10", fechaFinPrevista: "2026-12-20", fechaFinReal: "2026-12-18" },
        { fechaInicio: "2026-12-15", fechaFinPrevista: "2026-12-28", fechaFinReal: "2026-12-26" },
      ]),
    ).toBe("Finalizado");
  });

  it("derives earliest activation date and latest deactivation date only when all actions are finished", () => {
    expect(calcularFechasPlan([])).toEqual({ fechaActivacion: null, fechaDesactivacion: null });

    expect(
      calcularFechasPlan([
        { fechaInicio: "2026-12-15", fechaFinPrevista: "2026-12-30", fechaFinReal: "2026-12-20" },
        { fechaInicio: "2026-12-10", fechaFinPrevista: "2027-01-10", fechaFinReal: null },
      ]),
    ).toEqual({ fechaActivacion: "2026-12-10", fechaDesactivacion: null });

    expect(
      calcularFechasPlan([
        { fechaInicio: "2026-12-15", fechaFinPrevista: "2026-12-30", fechaFinReal: "2026-12-20" },
        { fechaInicio: "2026-12-10", fechaFinPrevista: "2026-12-29", fechaFinReal: "2026-12-27" },
      ]),
    ).toEqual({ fechaActivacion: "2026-12-10", fechaDesactivacion: "2026-12-27" });
  });

  it("computes action status and overdue replanification flag", () => {
    expect(
      calcularEstadoAccion({ fechaInicio: null, fechaFinPrevista: null, fechaFinReal: null }),
    ).toBe("Definida");
    expect(
      calcularEstadoAccion({
        fechaInicio: null,
        fechaFinPrevista: "2027-01-10",
        fechaFinReal: null,
      }),
    ).toBe("Planificada");
    expect(
      calcularEstadoAccion({
        fechaInicio: "2026-12-20",
        fechaFinPrevista: "2027-01-10",
        fechaFinReal: null,
      }),
    ).toBe("Activa");
    expect(
      calcularEstadoAccion({
        fechaInicio: "2026-12-20",
        fechaFinPrevista: "2027-01-10",
        fechaFinReal: "2026-12-28",
      }),
    ).toBe("Finalizada");

    expect(
      necesitaReplanificacionAccion(
        { fechaFinPrevista: "2026-12-25", fechaFinReal: null },
        "2026-12-30",
      ),
    ).toBe(true);
    expect(
      necesitaReplanificacionAccion(
        { fechaFinPrevista: "2026-12-30", fechaFinReal: null },
        "2026-12-30",
      ),
    ).toBe(false);
    expect(
      necesitaReplanificacionAccion(
        { fechaFinPrevista: "2026-12-25", fechaFinReal: "2026-12-28" },
        "2026-12-30",
      ),
    ).toBe(false);
  });
});

describe("validarAccionPlan", () => {
  const baseEntrada = {
    tipo: "mitigacion" as const,
    esCreacion: true,
    accion: "Establecer hitos intermedios con el proveedor",
    responsable: "Persona Prueba01",
    responsablesAutorizados: ["Persona Prueba01", "Persona Prueba02"],
    fechaInicio: "2026-12-10",
    fechaFinPrevista: "2027-01-15",
    fechaFinReal: null,
    fechaBaseProyecto: "2026-10-01",
    fechaMaterializado: null,
    hoyIso: "2026-12-30",
  };

  it("accepts valid PM action including future planned dates", () => {
    expect(validarAccionPlan(baseEntrada)).toEqual({ ok: true, errores: [] });
  });

  it("rejects unauthorized responsible on create, but allows unchanged legacy responsible on edit", () => {
    const errCrear = validarAccionPlan({
      ...baseEntrada,
      responsable: "Persona Prueba99",
    });
    expect(errCrear.ok).toBe(false);
    expect(errCrear.errores[0]).toContain("responsables autorizados");

    const okLegacy = validarAccionPlan({
      ...baseEntrada,
      esCreacion: false,
      responsable: "Persona Prueba99",
      responsableAnterior: "Persona Prueba99",
    });
    expect(okLegacy.ok).toBe(true);
  });

  it("rejects fechaFinReal in the future (#255)", () => {
    const res = validarAccionPlan({
      ...baseEntrada,
      fechaFinReal: "2027-01-02",
    });
    expect(res.ok).toBe(false);
    expect(res.errores.some((e) => e.includes("fecha fin real no puede ser posterior"))).toBe(true);
  });

  it("requires fechaFinPrevista >= fechaInicio when fechaInicio is set", () => {
    const sinPrevista = validarAccionPlan({
      ...baseEntrada,
      fechaFinPrevista: null,
    });
    expect(sinPrevista.ok).toBe(false);
    expect(sinPrevista.errores[0]).toContain("fecha fin prevista es obligatoria");

    const previstaAnterior = validarAccionPlan({
      ...baseEntrada,
      fechaInicio: "2026-12-20",
      fechaFinPrevista: "2026-12-15",
    });
    expect(previstaAnterior.ok).toBe(false);
    expect(previstaAnterior.errores[0]).toContain("anterior a la fecha de inicio");
  });

  it("enforces fechaInicio >= MIN(fechaedicion) (#90)", () => {
    const res = validarAccionPlan({
      ...baseEntrada,
      fechaInicio: "2026-09-15",
      fechaBaseProyecto: "2026-10-01",
    });
    expect(res.ok).toBe(false);
    expect(res.errores[0]).toContain("primera edición del proyecto");
  });

  it("requires fechaInicio <= fechaFinReal when fechaFinReal is set", () => {
    const sinInicio = validarAccionPlan({
      ...baseEntrada,
      fechaInicio: null,
      fechaFinPrevista: "2026-12-25",
      fechaFinReal: "2026-12-20",
    });
    expect(sinInicio.ok).toBe(false);
    expect(sinInicio.errores.some((e) => e.includes("fecha de inicio es obligatoria"))).toBe(true);

    const finAnterior = validarAccionPlan({
      ...baseEntrada,
      fechaInicio: "2026-12-22",
      fechaFinPrevista: "2026-12-30",
      fechaFinReal: "2026-12-20",
    });
    expect(finAnterior.ok).toBe(false);
    expect(
      finAnterior.errores.some((e) =>
        e.includes("fecha fin real no puede ser anterior a la fecha de inicio"),
      ),
    ).toBe(true);
  });

  it("enforces PC-only fechaInicio >= fechaMaterializado when creating or modifying fechaInicio", () => {
    const pcInvalido = validarAccionPlan({
      ...baseEntrada,
      tipo: "contingencia",
      fechaInicio: "2026-12-10",
      fechaMaterializado: "2026-12-15",
    });
    expect(pcInvalido.ok).toBe(false);
    expect(pcInvalido.errores[0]).toContain("fecha de materialización");

    const pcValido = validarAccionPlan({
      ...baseEntrada,
      tipo: "contingencia",
      fechaInicio: "2026-12-15",
      fechaMaterializado: "2026-12-15",
    });
    expect(pcValido.ok).toBe(true);

    // Unchanged legacy fechaInicio on edit is preserved even if earlier than fechaMaterializado.
    const pcSinCambio = validarAccionPlan({
      ...baseEntrada,
      tipo: "contingencia",
      esCreacion: false,
      fechaInicio: "2026-12-10",
      fechaInicioAnterior: "2026-12-10",
      fechaMaterializado: "2026-12-15",
    });
    expect(pcSinCambio.ok).toBe(true);

    // PM actions ignore fechaMaterializado.
    const pmIgnoraMat = validarAccionPlan({
      ...baseEntrada,
      tipo: "mitigacion",
      fechaInicio: "2026-12-10",
      fechaMaterializado: "2026-12-15",
    });
    expect(pmIgnoraMat.ok).toBe(true);
  });
});

describe("validarPriorizacionEdicion", () => {
  it("validates a complete 1..N permutation and returns only modified risk IDs", () => {
    const res = validarPriorizacionEdicion({
      riesgosActivosIds: [10, 20, 30],
      propuestas: [
        { idRiesgo: 10, priorizacion: 2 },
        { idRiesgo: 20, priorizacion: 1 },
        { idRiesgo: 30, priorizacion: 3 },
      ],
      priorizacionesActuales: new Map([
        [10, 1],
        [20, 2],
        [30, 3],
      ]),
    });
    expect(res).toEqual({
      ok: true,
      error: null,
      cambios: [
        { idRiesgo: 10, priorizacion: 2 },
        { idRiesgo: 20, priorizacion: 1 },
      ],
    });
  });

  it("handles editions with zero active risks", () => {
    expect(
      validarPriorizacionEdicion({
        riesgosActivosIds: [],
        propuestas: [],
        priorizacionesActuales: new Map(),
      }),
    ).toEqual({ ok: true, error: null, cambios: [] });

    const conExtra = validarPriorizacionEdicion({
      riesgosActivosIds: [],
      propuestas: [{ idRiesgo: 10, priorizacion: 1 }],
      priorizacionesActuales: new Map(),
    });
    expect(conExtra.ok).toBe(false);
  });

  it("rejects duplicates, gaps/nulls, out-of-range values, missing risks and non-active risks", () => {
    const duplicado = validarPriorizacionEdicion({
      riesgosActivosIds: [10, 20],
      propuestas: [
        { idRiesgo: 10, priorizacion: 1 },
        { idRiesgo: 20, priorizacion: 1 },
      ],
      priorizacionesActuales: new Map(),
    });
    expect(duplicado.ok).toBe(false);
    expect(duplicado.error).toContain("repetida");

    const fueraRango = validarPriorizacionEdicion({
      riesgosActivosIds: [10, 20],
      propuestas: [
        { idRiesgo: 10, priorizacion: 1 },
        { idRiesgo: 20, priorizacion: 3 },
      ],
      priorizacionesActuales: new Map(),
    });
    expect(fueraRango.ok).toBe(false);
    expect(fueraRango.error).toContain("entre 1 y 2");

    const nulo = validarPriorizacionEdicion({
      riesgosActivosIds: [10, 20],
      propuestas: [
        { idRiesgo: 10, priorizacion: 1 },
        { idRiesgo: 20, priorizacion: null },
      ],
      priorizacionesActuales: new Map(),
    });
    expect(nulo.ok).toBe(false);

    const faltante = validarPriorizacionEdicion({
      riesgosActivosIds: [10, 20],
      propuestas: [{ idRiesgo: 10, priorizacion: 1 }],
      priorizacionesActuales: new Map(),
    });
    expect(faltante.ok).toBe(false);

    const retirado = validarPriorizacionEdicion({
      riesgosActivosIds: [10],
      propuestas: [
        { idRiesgo: 10, priorizacion: 1 },
        { idRiesgo: 99, priorizacion: 2 },
      ],
      priorizacionesActuales: new Map(),
    });
    expect(retirado.ok).toBe(false);
    expect(retirado.error).toContain("no está activo");
  });
});
