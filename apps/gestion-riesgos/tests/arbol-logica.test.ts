import { describe, expect, it } from "vitest";
import {
  esAccionVencida,
  escaparLike,
  esRiesgoRetirado,
  esSi,
  evaluarPublicabilidadEdicion,
  evaluarPublicabilidadPlan,
  evaluarPublicabilidadRiesgo,
  fechaHoraIso,
  fechaIso,
  ordenarRiesgos,
  resumirPublicabilidad,
  tecnicoAutorizadoEnProyecto,
} from "../src/server/publicabilidad.js";

describe("escaparLike", () => {
  it("escapa barra invertida, porcentaje y guion bajo", () => {
    expect(escaparLike("EXP_100%\\prueba")).toBe("EXP\\_100\\%\\\\prueba");
    expect(escaparLike("sin comodines")).toBe("sin comodines");
  });
});

describe("fechaIso y fechaHoraIso", () => {
  it("conserva el día calendario local de fechas sin zona horaria", () => {
    expect(fechaIso(new Date(2026, 11, 21, 0, 0, 0))).toBe("2026-12-21");
    expect(fechaHoraIso(new Date(2026, 11, 21, 9, 5, 0))).toBe("2026-12-21 09:05");
    expect(fechaIso("2026-12-21T00:00:00Z")).toBe("2026-12-21");
    expect(fechaIso(null)).toBeNull();
  });
});

describe("esSi y esRiesgoRetirado", () => {
  it("reconoce afirmaciones habituales de la base heredada", () => {
    expect(esSi("Sí")).toBe(true);
    expect(esSi("si")).toBe(true);
    expect(esSi("  SÍ  ")).toBe(true);
    expect(esSi("No")).toBe(false);
    expect(esSi(null)).toBe(false);
  });

  it("detecta riesgos retirados por fecha o por estado", () => {
    expect(esRiesgoRetirado({ estado: "Detectado", fecharetirado: "2026-10-01" })).toBe(true);
    expect(esRiesgoRetirado({ estado: "Retirado", fecharetirado: null })).toBe(true);
    expect(esRiesgoRetirado({ estado: "Retirado sin visar", fecharetirado: null })).toBe(true);
    expect(esRiesgoRetirado({ estado: "Detectado", fecharetirado: null })).toBe(false);
  });
});

describe("regla de publicabilidad 2026-11-02", () => {
  it("una edición publicada nunca aparece incompleta en ningún nivel", () => {
    expect(
      evaluarPublicabilidadEdicion({
        publicada: true,
        enUte: true,
        tieneEvidenciaUte: false,
        tieneSuministradores: true,
        tieneEvidenciaSuministrador: false,
      }),
    ).toEqual({ incompleto: false, motivos: [] });

    expect(
      evaluarPublicabilidadRiesgo({
        publicada: true,
        retirado: false,
        hayErrorEnRiesgo: true,
        impactoGlobal: null,
        valoracion: null,
      }),
    ).toEqual({ incompleto: false, motivo: null });

    expect(
      evaluarPublicabilidadPlan({
        publicada: true,
        tipo: "PM",
        estadoRiesgo: "Detectado",
        riesgoRetirado: false,
        totalAcciones: 0,
      }),
    ).toEqual({ incompleto: false, motivo: null });
  });

  it("una edición activa solo se marca incompleta por comprobaciones propias de edición", () => {
    const conFaltas = evaluarPublicabilidadEdicion({
      publicada: false,
      enUte: true,
      tieneEvidenciaUte: false,
      tieneSuministradores: true,
      tieneEvidenciaSuministrador: false,
    });
    expect(conFaltas.incompleto).toBe(true);
    expect(conFaltas.motivos).toHaveLength(2);

    const completa = evaluarPublicabilidadEdicion({
      publicada: false,
      enUte: true,
      tieneEvidenciaUte: true,
      tieneSuministradores: true,
      tieneEvidenciaSuministrador: true,
    });
    expect(completa).toEqual({ incompleto: false, motivos: [] });
  });

  it("un riesgo activo es incompleto si tiene error o le falta impacto global o valoración", () => {
    expect(
      evaluarPublicabilidadRiesgo({
        publicada: false,
        retirado: false,
        hayErrorEnRiesgo: true,
        impactoGlobal: "Alto",
        valoracion: "Alto",
      }).incompleto,
    ).toBe(true);

    expect(
      evaluarPublicabilidadRiesgo({
        publicada: false,
        retirado: false,
        hayErrorEnRiesgo: false,
        impactoGlobal: null,
        valoracion: "Alto",
      }).incompleto,
    ).toBe(true);

    expect(
      evaluarPublicabilidadRiesgo({
        publicada: false,
        retirado: false,
        hayErrorEnRiesgo: false,
        impactoGlobal: "Medio",
        valoracion: "",
      }).incompleto,
    ).toBe(true);

    expect(
      evaluarPublicabilidadRiesgo({
        publicada: false,
        retirado: false,
        hayErrorEnRiesgo: false,
        impactoGlobal: "Medio",
        valoracion: "Medio",
      }),
    ).toEqual({ incompleto: false, motivo: null });

    expect(
      evaluarPublicabilidadRiesgo({
        publicada: false,
        retirado: true,
        hayErrorEnRiesgo: true,
        impactoGlobal: null,
        valoracion: null,
      }),
    ).toEqual({ incompleto: false, motivo: null });
  });

  it("un plan PM o PC en edición activa sin acciones es incompleto salvo riesgo Aceptado o Retirado", () => {
    expect(
      evaluarPublicabilidadPlan({
        publicada: false,
        tipo: "PM",
        estadoRiesgo: "Detectado",
        riesgoRetirado: false,
        totalAcciones: 0,
      }).incompleto,
    ).toBe(true);

    expect(
      evaluarPublicabilidadPlan({
        publicada: false,
        tipo: "PC",
        estadoRiesgo: "Detectado",
        riesgoRetirado: false,
        totalAcciones: 0,
      }).incompleto,
    ).toBe(true);

    expect(
      evaluarPublicabilidadPlan({
        publicada: false,
        tipo: "PM",
        estadoRiesgo: "Aceptado",
        riesgoRetirado: false,
        totalAcciones: 0,
      }),
    ).toEqual({ incompleto: false, motivo: null });

    expect(
      evaluarPublicabilidadPlan({
        publicada: false,
        tipo: "PC",
        estadoRiesgo: "Retirado",
        riesgoRetirado: true,
        totalAcciones: 0,
      }),
    ).toEqual({ incompleto: false, motivo: null });

    expect(
      evaluarPublicabilidadPlan({
        publicada: false,
        tipo: "PM",
        estadoRiesgo: "Detectado",
        riesgoRetirado: false,
        totalAcciones: 1,
      }),
    ).toEqual({ incompleto: false, motivo: null });
  });

  it("las acciones vencidas son informativas y no marcan incompleto el árbol", () => {
    expect(
      esAccionVencida({ fechaFinPrevista: "2026-12-01", fechaFinReal: null }, "2026-12-29"),
    ).toBe(true);
    expect(
      esAccionVencida({ fechaFinPrevista: "2026-12-01", fechaFinReal: "2026-11-30" }, "2026-12-29"),
    ).toBe(false);
    expect(
      esAccionVencida({ fechaFinPrevista: "2027-01-10", fechaFinReal: null }, "2026-12-29"),
    ).toBe(false);
  });

  it("resume la publicabilidad sin propagar incompletos de hijos a la edición", () => {
    expect(
      resumirPublicabilidad(false, [
        { incompleto: false, planes: [{ incompleto: true }] },
        { incompleto: true, planes: [] },
      ]),
    ).toEqual({
      publicable: false,
      totalIncompletos: 2,
      edicionIncompleta: false,
      riesgosIncompletos: 1,
      planesIncompletos: 1,
    });
  });
});

describe("ordenarRiesgos", () => {
  const muestra = [
    { idRiesgo: 10, codigo: "R003", priorizacion: 1 },
    { idRiesgo: 11, codigo: "R001", priorizacion: null },
    { idRiesgo: 12, codigo: "R002", priorizacion: 2 },
  ];

  it("ordena por prioridad ascendente con nulos al final cuando no incluye retirados", () => {
    expect(ordenarRiesgos(muestra, false).map((r) => r.codigo)).toEqual(["R003", "R002", "R001"]);
  });

  it("ordena por código de riesgo cuando incluye retirados", () => {
    expect(ordenarRiesgos(muestra, true).map((r) => r.codigo)).toEqual(["R001", "R002", "R003"]);
  });
});

describe("tecnicoAutorizadoEnProyecto", () => {
  it("autoriza por responsable de expediente o por cadena de autorizados sin distinguir mayúsculas", () => {
    expect(
      tecnicoAutorizadoEnProyecto(
        { usuarioId: "1", nombre: "Persona Prueba99" },
        { responsablesExpedienteIds: [1, 2], cadenaNombreAutorizados: null },
      ),
    ).toBe(true);

    expect(
      tecnicoAutorizadoEnProyecto(
        { usuarioId: "99", nombre: "Persona Prueba02" },
        {
          responsablesExpedienteIds: [1],
          cadenaNombreAutorizados: "Persona Prueba01; persona prueba02 ",
        },
      ),
    ).toBe(true);

    expect(
      tecnicoAutorizadoEnProyecto(
        { usuarioId: "99", nombre: "Persona Prueba09" },
        {
          responsablesExpedienteIds: [1],
          cadenaNombreAutorizados: "Persona Prueba01;Persona Prueba02",
        },
      ),
    ).toBe(false);
  });
});
