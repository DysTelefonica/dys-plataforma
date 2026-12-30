import { describe, expect, it } from "vitest";
import {
  CODIGO_BIBLIOTECA_RETIPIFICAR,
  calcularEstadoRiesgo,
  calcularRequierePlanContingencia,
  diferenciaDiasCalendario,
  esCodigoBibliotecaReservado,
  esFechaIsoCalendarioValida,
  siguienteCodigoBiblioteca,
  validarCancelacionAceptacion,
  validarCancelacionRetirada,
  validarFechaIsoNoFutura,
  validarPropuestaAceptacion,
  validarPropuestaRetirada,
  validarVisadoAceptacion,
  validarVisadoRetirada,
} from "../src/server/estados-riesgo-logica.js";

describe("fechas ISO de calendario estrictas", () => {
  it("valida fechas reales y rechaza fechas imposibles de calendario", () => {
    expect(esFechaIsoCalendarioValida("2026-12-30")).toBe(true);
    expect(esFechaIsoCalendarioValida("2024-02-29")).toBe(true); // leap year
    expect(esFechaIsoCalendarioValida("2026-02-29")).toBe(false); // non-leap year
    expect(esFechaIsoCalendarioValida("2026-02-30")).toBe(false);
    expect(esFechaIsoCalendarioValida("2026-04-31")).toBe(false);
    expect(esFechaIsoCalendarioValida("2026-13-01")).toBe(false);
    expect(esFechaIsoCalendarioValida("30/12/2026")).toBe(false);
    expect(esFechaIsoCalendarioValida("")).toBe(false);
  });

  it("rechaza fechas futuras y calcula diferencia en días calendario", () => {
    expect(validarFechaIsoNoFutura("2026-12-30", "2026-12-30")).toBeNull();
    expect(validarFechaIsoNoFutura("2026-12-31", "2026-12-30")).toContain("posterior");
    expect(validarFechaIsoNoFutura("2026-02-30", "2026-12-30")).toContain("válida");
    expect(diferenciaDiasCalendario("2026-12-20", "2026-12-30")).toBe(10);
    expect(diferenciaDiasCalendario("2026-12-30", "2026-12-30")).toBe(0);
  });
});

describe("precedencia de estados y RequierePlanContingencia (Riesgo.cls:700-748, 917-949)", () => {
  it("aplica la precedencia Aceptacion > Retirada > Materializado > Incompleto > Cerrado/Activo/Planificado/Detectado", () => {
    // Acceptance beats everything else.
    expect(
      calcularEstadoRiesgo({
        mitigacion: "Aceptar",
        fechaJustificacionAceptacion: "2026-12-20",
        fechaAprobacionAceptacion: "2026-12-22",
        fechaRetirado: "2026-12-21",
        fechaMaterializado: "2026-12-19",
        fichaCompleta: false,
      }),
    ).toBe("Aceptado");

    expect(
      calcularEstadoRiesgo({
        mitigacion: "Aceptar",
        fechaJustificacionAceptacion: "2026-12-20",
        fechaRechazoAceptacion: "2026-12-22",
        fichaCompleta: true,
      }),
    ).toBe("AceptadoRechazado");

    expect(
      calcularEstadoRiesgo({
        mitigacion: "Aceptar",
        fechaJustificacionAceptacion: "2026-12-20",
        fichaCompleta: true,
      }),
    ).toBe("AceptadoSinVisar");

    // Retirement beats Materializado & Incompleto.
    expect(
      calcularEstadoRiesgo({
        mitigacion: "Mitigar",
        fechaRetirado: "2026-12-25",
        fechaAprobacionRetiro: "2026-12-26",
        fechaMaterializado: "2026-12-20",
        fichaCompleta: false,
      }),
    ).toBe("Retirado");

    expect(
      calcularEstadoRiesgo({
        mitigacion: "Mitigar",
        fechaRetirado: "2026-12-25",
        fechaRechazoRetiro: "2026-12-26",
        fichaCompleta: true,
      }),
    ).toBe("RetiradoRechazado");

    expect(
      calcularEstadoRiesgo({
        mitigacion: "Mitigar",
        fechaRetirado: "2026-12-25",
        fichaCompleta: true,
      }),
    ).toBe("RetiradoSinVisar");

    // Materializado beats Incompleto.
    expect(
      calcularEstadoRiesgo({
        mitigacion: "Mitigar",
        fechaMaterializado: "2026-12-18",
        fichaCompleta: false,
      }),
    ).toBe("Materializado");

    // Incompleto beats Cerrado/Activo/Planificado/Detectado.
    expect(
      calcularEstadoRiesgo({
        mitigacion: "Mitigar",
        fichaCompleta: false,
        fechaCerrado: "2026-12-18",
      }),
    ).toBe("Incompleto");

    // Base lifecycle: Cerrado > Activo > Planificado > Detectado.
    expect(
      calcularEstadoRiesgo({
        mitigacion: "Mitigar",
        fichaCompleta: true,
        planesPm: [
          {
            acciones: [
              {
                fechaInicio: "2026-12-01",
                fechaFinPrevista: "2026-12-15",
                fechaFinReal: "2026-12-12",
              },
            ],
          },
        ],
      }),
    ).toBe("Cerrado");

    expect(
      calcularEstadoRiesgo({
        mitigacion: "Mitigar",
        fichaCompleta: true,
        planesPm: [
          {
            acciones: [
              {
                fechaInicio: "2026-12-01",
                fechaFinPrevista: "2026-12-25",
                fechaFinReal: null,
              },
            ],
          },
        ],
      }),
    ).toBe("Activo");

    expect(
      calcularEstadoRiesgo({
        mitigacion: "Mitigar",
        fichaCompleta: true,
        planesPm: [
          {
            acciones: [
              {
                fechaInicio: null,
                fechaFinPrevista: "2026-12-25",
                fechaFinReal: null,
              },
            ],
          },
        ],
      }),
    ).toBe("Planificado");

    expect(
      calcularEstadoRiesgo({
        mitigacion: "Mitigar",
        fichaCompleta: true,
        planesPm: [],
      }),
    ).toBe("Detectado");
  });

  it("calcula RequierePlanContingencia acorde a estado y valoración", () => {
    expect(calcularRequierePlanContingencia({ estado: "Retirado", valoracion: "Muy Alto" })).toBe(
      "No",
    );
    expect(calcularRequierePlanContingencia({ estado: "Aceptado", valoracion: "Alto" })).toBe("No");
    expect(calcularRequierePlanContingencia({ estado: "Materializado", valoracion: "Bajo" })).toBe(
      "Sí",
    );
    expect(calcularRequierePlanContingencia({ estado: "Activo", valoracion: "Alto" })).toBe("Sí");
    expect(calcularRequierePlanContingencia({ estado: "Detectado", valoracion: "Muy Alto" })).toBe(
      "Sí",
    );
    expect(calcularRequierePlanContingencia({ estado: "Detectado", valoracion: "Medio" })).toBe(
      "No",
    );
  });
});

describe("transiciones de aceptación (GR-075, GR-076, GR-080..GR-082)", () => {
  it("valida propuesta y exige nueva justificación tras un rechazo de Calidad", () => {
    expect(
      validarPropuestaAceptacion({
        estadoCalculado: "Detectado",
        fichaCompleta: true,
        justificacion: "Impacto asumible dentro del margen del proyecto",
        justificacionAnterior: null,
        fecha: "2026-12-29",
        hoyIso: "2026-12-30",
      }),
    ).toEqual({ ok: true });

    // Blocked states -> 409
    for (const est of [
      "Incompleto",
      "Retirado",
      "RetiradoSinVisar",
      "Materializado",
      "Aceptado",
    ] as const) {
      const res = validarPropuestaAceptacion({
        estadoCalculado: est,
        fichaCompleta: est !== "Incompleto",
        justificacion: "Justificación válida",
        justificacionAnterior: null,
        fecha: "2026-12-29",
        hoyIso: "2026-12-30",
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.estadoHttp).toBe(409);
    }

    // Re-propose after rejection with identical justification -> 400
    const mismaJust = validarPropuestaAceptacion({
      estadoCalculado: "AceptadoRechazado",
      fichaCompleta: true,
      justificacion: "  Justificación previa  ",
      justificacionAnterior: "Justificacion previa",
      fecha: "2026-12-30",
      hoyIso: "2026-12-30",
    });
    expect(mismaJust.ok).toBe(false);
    if (!mismaJust.ok) expect(mismaJust.estadoHttp).toBe(400);

    // Re-propose after rejection with different justification -> ok
    expect(
      validarPropuestaAceptacion({
        estadoCalculado: "AceptadoRechazado",
        fichaCompleta: true,
        justificacion: "Nueva justificación ampliada con análisis económico",
        justificacionAnterior: "Justificación previa",
        fecha: "2026-12-30",
        hoyIso: "2026-12-30",
      }),
    ).toEqual({ ok: true });
  });

  it("valida cancelación y visado de aceptación", () => {
    expect(
      validarCancelacionAceptacion({ enEstadoAceptacion: false, nuevaMitigacion: "Mitigar" }),
    ).toMatchObject({ ok: false, estadoHttp: 409 });
    expect(
      validarCancelacionAceptacion({ enEstadoAceptacion: true, nuevaMitigacion: "Aceptar" }),
    ).toMatchObject({ ok: false, estadoHttp: 400 });
    expect(
      validarCancelacionAceptacion({ enEstadoAceptacion: true, nuevaMitigacion: "Mitigar" }),
    ).toEqual({ ok: true });

    expect(
      validarVisadoAceptacion({
        estadoCalculado: "AceptadoSinVisar",
        accion: "aprobar",
        fecha: "2026-12-30",
        hoyIso: "2026-12-30",
      }),
    ).toEqual({ ok: true });
    expect(
      validarVisadoAceptacion({
        estadoCalculado: "Aceptado",
        accion: "aprobar",
        fecha: "2026-12-30",
        hoyIso: "2026-12-30",
      }),
    ).toMatchObject({ ok: false, estadoHttp: 409 });
    expect(
      validarVisadoAceptacion({
        estadoCalculado: "Aceptado",
        accion: "quitar-aprobacion",
        fecha: "2026-12-30",
        hoyIso: "2026-12-30",
      }),
    ).toEqual({ ok: true });
    expect(
      validarVisadoAceptacion({
        estadoCalculado: "AceptadoRechazado",
        accion: "quitar-rechazo",
        fecha: "2026-12-30",
        hoyIso: "2026-12-30",
      }),
    ).toEqual({ ok: true });
  });
});

describe("transiciones de retirada (GR-077..GR-081)", () => {
  it("valida fechaRetirado >= fechaEdicion, <= hoy y bloqueo en estado de aceptación", () => {
    expect(
      validarPropuestaRetirada({
        enEstadoAceptacion: true,
        estadoCalculado: "AceptadoSinVisar",
        fechaRetirado: "2026-12-28",
        fechaEdicion: "2026-12-15",
        justificacion: "No aplica",
        hoyIso: "2026-12-30",
      }),
    ).toMatchObject({ ok: false, estadoHttp: 409 });

    expect(
      validarPropuestaRetirada({
        enEstadoAceptacion: false,
        estadoCalculado: "Activo",
        fechaRetirado: "2026-12-10",
        fechaEdicion: "2026-12-15",
        justificacion: "Hito superado",
        hoyIso: "2026-12-30",
      }),
    ).toMatchObject({ ok: false, estadoHttp: 400 });

    expect(
      validarPropuestaRetirada({
        enEstadoAceptacion: false,
        estadoCalculado: "Activo",
        fechaRetirado: "2026-12-28",
        fechaEdicion: "2026-12-15",
        justificacion: "Hito superado sin incidencia",
        hoyIso: "2026-12-30",
      }),
    ).toEqual({ ok: true });

    expect(validarCancelacionRetirada({ enEstadoRetirada: false })).toMatchObject({
      ok: false,
      estadoHttp: 409,
    });
    expect(validarCancelacionRetirada({ enEstadoRetirada: true })).toEqual({ ok: true });

    expect(
      validarVisadoRetirada({
        estadoCalculado: "RetiradoSinVisar",
        accion: "aprobar",
        fecha: "2026-12-30",
        hoyIso: "2026-12-30",
      }),
    ).toEqual({ ok: true });
    expect(
      validarVisadoRetirada({
        estadoCalculado: "Retirado",
        accion: "quitar-aprobacion",
        fecha: "2026-12-30",
        hoyIso: "2026-12-30",
      }),
    ).toEqual({ ok: true });
    expect(
      validarVisadoRetirada({
        estadoCalculado: "RetiradoRechazado",
        accion: "quitar-rechazo",
        fecha: "2026-12-30",
        hoyIso: "2026-12-30",
      }),
    ).toEqual({ ok: true });
  });
});

describe("biblioteca de riesgos: generación de código R-PR-NN y protección R-PR-30 (GR-101..GR-104)", () => {
  it("genera códigos secuenciales R-PR-NN evitando el reservado R-PR-30", () => {
    expect(siguienteCodigoBiblioteca([])).toBe("R-PR-01");
    expect(siguienteCodigoBiblioteca(["BIB-001", "BIB-002"])).toBe("R-PR-01");
    expect(siguienteCodigoBiblioteca(["R-PR-01", "R-PR-09"])).toBe("R-PR-10");
    expect(siguienteCodigoBiblioteca(["R-PR-29"])).toBe("R-PR-31");
    expect(siguienteCodigoBiblioteca(["R-PR-05", "R-PR-30", "R-PR-12"])).toBe("R-PR-31");
    expect(siguienteCodigoBiblioteca(["R-PR-99"])).toBe("R-PR-100");
  });

  it("identifica el código reservado R-PR-30 de forma insensible a mayúsculas y espacios", () => {
    expect(esCodigoBibliotecaReservado(CODIGO_BIBLIOTECA_RETIPIFICAR)).toBe(true);
    expect(esCodigoBibliotecaReservado(" r-pr-30 ")).toBe(true);
    expect(esCodigoBibliotecaReservado("R-PR-31")).toBe(false);
    expect(esCodigoBibliotecaReservado(null)).toBe(false);
  });
});
