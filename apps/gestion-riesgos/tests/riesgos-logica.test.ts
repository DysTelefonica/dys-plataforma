import { describe, expect, it } from "vitest";
import {
  buscarValoracionEnMatriz,
  CODIGO_BIBLIOTECA_RETIPIFICAR,
  calcularCodigoUnico,
  calcularEstadoRetipificacion,
  calcularFechaMaxProximaPublicacion,
  calcularImpactoGlobal,
  calcularRequierePlanContingencia,
  detectarCicloRiesgoPrincipal,
  evaluarEliminacionRiesgo,
  limpiarCamposAceptacionSiNoAceptar,
  motivoEstadoNoGuardable,
  siguienteCodigoRiesgoEnEdicion,
  validarPriorizacionOpcional,
  validarRiesgo,
} from "../src/server/riesgos-logica.js";

const MATRIZ = [
  { impacto: "Muy Bajo", vulnerabilidad: "Muy Bajo", valoracion: "Bajo" },
  { impacto: "Bajo", vulnerabilidad: "Bajo", valoracion: "Bajo" },
  { impacto: "Medio", vulnerabilidad: "Medio", valoracion: "Medio" },
  { impacto: "Alto", vulnerabilidad: "Bajo", valoracion: "Alto" },
  { impacto: "Alto", vulnerabilidad: "Medio", valoracion: "Alto" },
  { impacto: "Alto", vulnerabilidad: "Alto", valoracion: "Muy Alto" },
  { impacto: "Muy Alto", vulnerabilidad: "Alto", valoracion: "Muy Alto" },
  { impacto: "Muy Alto", vulnerabilidad: "Muy Alto", valoracion: "Muy Alto" },
];

describe("calcularImpactoGlobal (GR-073)", () => {
  it("devuelve el máximo cuando plazo, calidad y coste difieren", () => {
    expect(calcularImpactoGlobal("Alto", "Medio", "Bajo")).toBe("Alto");
    expect(calcularImpactoGlobal("Muy Bajo", "Bajo", "Medio")).toBe("Medio");
    expect(calcularImpactoGlobal("Bajo", "Muy Alto", "Alto")).toBe("Muy Alto");
  });

  it("incrementa +1 cuando los tres coinciden en Bajo, Medio o Alto, y mantiene extremos 1 y 5", () => {
    expect(calcularImpactoGlobal("Muy Bajo", "Muy Bajo", "Muy Bajo")).toBe("Muy Bajo");
    expect(calcularImpactoGlobal("Bajo", "Bajo", "Bajo")).toBe("Medio");
    expect(calcularImpactoGlobal("Medio", "Medio", "Medio")).toBe("Alto");
    expect(calcularImpactoGlobal("Alto", "Alto", "Alto")).toBe("Muy Alto");
    expect(calcularImpactoGlobal("Muy Alto", "Muy Alto", "Muy Alto")).toBe("Muy Alto");
  });

  it("devuelve null si falta algún nivel o es inválido", () => {
    expect(calcularImpactoGlobal("", "Medio", "Medio")).toBeNull();
    expect(calcularImpactoGlobal("Otro", "Medio", "Medio")).toBeNull();
  });
});

describe("buscarValoracionEnMatriz y calcularRequierePlanContingencia (GR-074)", () => {
  it("resuelve valoración exacta desde la matriz tbriesgosvaloracion [GR-209/calcular-la-valoracion]", () => {
    expect(buscarValoracionEnMatriz("Alto", "Bajo", MATRIZ)).toBe("Alto");
    expect(buscarValoracionEnMatriz("Alto", "Alto", MATRIZ)).toBe("Muy Alto");
    expect(buscarValoracionEnMatriz("Medio", "Medio", MATRIZ)).toBe("Medio");
    expect(buscarValoracionEnMatriz("Muy Bajo", "Alto", MATRIZ)).toBeNull();
  });

  it("determina si requiere plan de contingencia según estado y valoración [GR-210/decidir-si-lo-necesita]", () => {
    expect(calcularRequierePlanContingencia({ estado: "Retirado", valoracion: "Muy Alto" })).toBe(
      "No",
    );
    expect(calcularRequierePlanContingencia({ estado: "Aceptado", valoracion: "Muy Alto" })).toBe(
      "No",
    );
    expect(calcularRequierePlanContingencia({ estado: "Materializado", valoracion: "Bajo" })).toBe(
      "Sí",
    );
    expect(calcularRequierePlanContingencia({ estado: "Detectado", valoracion: "Alto" })).toBe(
      "Sí",
    );
    expect(calcularRequierePlanContingencia({ estado: "Detectado", valoracion: "Muy Alto" })).toBe(
      "Sí",
    );
    expect(calcularRequierePlanContingencia({ estado: "Detectado", valoracion: "Medio" })).toBe(
      "No",
    );
    expect(calcularRequierePlanContingencia({ estado: "Detectado", valoracion: "Bajo" })).toBe(
      "No",
    );
    // A retirement not yet approved does not exempt the risk (`Riesgo.cls:917`).
    for (const estado of ["RetiradoSinJustificar", "RetiradoSinVisar", "RetiradoRechazado"]) {
      expect(calcularRequierePlanContingencia({ estado, valoracion: "Alto" }), estado).toBe("Sí");
    }
  });
});

describe("códigos automáticos de riesgo", () => {
  it("calcula R001..Rnnn a partir del máximo ordinal y codigounico con padStart(3)", () => {
    expect(siguienteCodigoRiesgoEnEdicion([])).toBe("R001");
    expect(siguienteCodigoRiesgoEnEdicion(["R001", "R004", "R002"])).toBe("R005");
    expect(calcularCodigoUnico(1, "R005")).toBe("001R005");
    expect(calcularCodigoUnico(51, "R012")).toBe("051R012");
    expect(calcularCodigoUnico(1234, "R001")).toBe("1234R001");
  });
});

describe("detección de ciclos en idriesgoprincipal", () => {
  it("rechaza autorreferencia, ciclos directos y ciclos indirectos", () => {
    const padres = new Map<number, number | null>([
      [1, null],
      [2, 1],
      [3, 2],
    ]);
    expect(detectarCicloRiesgoPrincipal(1, 1, padres)).toBe(true);
    expect(detectarCicloRiesgoPrincipal(1, 2, padres)).toBe(true);
    expect(detectarCicloRiesgoPrincipal(1, 3, padres)).toBe(true);
    expect(detectarCicloRiesgoPrincipal(3, 1, padres)).toBe(false);
    expect(detectarCicloRiesgoPrincipal(4, 3, padres)).toBe(false);
    expect(detectarCicloRiesgoPrincipal(1, null, padres)).toBe(false);
  });

  it("corta a los 100 saltos ante cadenas corruptas", () => {
    const padres = new Map<number, number | null>();
    for (let i = 1; i <= 110; i++) padres.set(i, i + 1);
    expect(detectarCicloRiesgoPrincipal(999, 1, padres, 100)).toBe(true);
  });
});

describe("retipificación R-PR-30 y limpieza de aceptación", () => {
  it("gestiona alta con R-PR-30, cambio a código normal y proyecto sin biblioteca", () => {
    const altaRetip = calcularEstadoRetipificacion({
      requiereBiblioteca: true,
      codigoAnterior: null,
      codigoNuevo: CODIGO_BIBLIOTECA_RETIPIFICAR,
      hoyIso: "2026-12-29",
    });
    expect(altaRetip).toEqual({
      codRiesgoBiblioteca: "R-PR-30",
      riesgoPendienteRetipificacion: "Sí",
      fechaRiesgoParaRetipificar: "2026-12-29",
      fechaRiesgoRetipificado: null,
    });

    const retipificado = calcularEstadoRetipificacion({
      requiereBiblioteca: true,
      codigoAnterior: "R-PR-30",
      codigoNuevo: "BIB-001",
      hoyIso: "2026-12-30",
    });
    expect(retipificado).toEqual({
      codRiesgoBiblioteca: "BIB-001",
      riesgoPendienteRetipificacion: "No",
      fechaRiesgoParaRetipificar: null,
      fechaRiesgoRetipificado: "2026-12-30",
    });

    const sinBib = calcularEstadoRetipificacion({
      requiereBiblioteca: false,
      codigoAnterior: "BIB-001",
      codigoNuevo: "BIB-001",
      hoyIso: "2026-12-30",
    });
    expect(sinBib).toEqual({
      codRiesgoBiblioteca: null,
      riesgoPendienteRetipificacion: null,
      fechaRiesgoParaRetipificar: null,
      fechaRiesgoRetipificado: null,
    });
  });

  it("limpia campos de aceptación cuando mitigacion != Aceptar y los preserva si es Aceptar", () => {
    const f = new Date("2026-12-10T00:00:00");
    const actuales = {
      fechamitigacionaceptar: f,
      justificacionaceptacionriesgo: "Justificación prueba",
      fechajustificacionaceptacionriesgo: f,
      fechaaprobacionaceptacionporcalidad: f,
      fecharechazoaceptacionporcalidad: null,
    };
    expect(limpiarCamposAceptacionSiNoAceptar("Aceptar", actuales)).toEqual(actuales);
    expect(limpiarCamposAceptacionSiNoAceptar("Reducir", actuales)).toEqual({
      fechamitigacionaceptar: null,
      justificacionaceptacionriesgo: null,
      fechajustificacionaceptacionriesgo: null,
      fechaaprobacionaceptacionporcalidad: null,
      fecharechazoaceptacionporcalidad: null,
    });
  });
});

describe("validarPriorizacionOpcional (#254)", () => {
  it("admite null, permite mantener la anterior, y valida rango 1..N y unicidad", () => {
    expect(
      validarPriorizacionOpcional({
        priorizacion: null,
        priorizacionAnterior: null,
        totalNoRetirados: 3,
        esCreacion: true,
        priorizacionesUsadasPorOtros: [1, 2],
      }),
    ).toBeNull();

    // Create allows up to N + 1 (4).
    expect(
      validarPriorizacionOpcional({
        priorizacion: 4,
        priorizacionAnterior: null,
        totalNoRetirados: 3,
        esCreacion: true,
        priorizacionesUsadasPorOtros: [1, 2],
      }),
    ).toBeNull();

    // Out of bounds (> N + 1).
    expect(
      validarPriorizacionOpcional({
        priorizacion: 5,
        priorizacionAnterior: null,
        totalNoRetirados: 3,
        esCreacion: true,
        priorizacionesUsadasPorOtros: [1, 2],
      }),
    ).toContain("entre 1 y 4");

    // Duplicate in edition.
    expect(
      validarPriorizacionOpcional({
        priorizacion: 2,
        priorizacionAnterior: 3,
        totalNoRetirados: 3,
        esCreacion: false,
        priorizacionesUsadasPorOtros: [1, 2],
      }),
    ).toContain("ya está asignada");

    // Unchanged priority on edit is always accepted.
    expect(
      validarPriorizacionOpcional({
        priorizacion: 3,
        priorizacionAnterior: 3,
        totalNoRetirados: 2,
        esCreacion: false,
        priorizacionesUsadasPorOtros: [1, 2],
      }),
    ).toBeNull();
  });
});

describe("validarRiesgo (Riesgo.cls:4689-4930)", () => {
  const base = () => ({
    esCreacion: true,
    esTecnico: false,
    requiereRiesgoDeBiblioteca: true,
    idRiesgoActual: null,
    descripcion: "Descripción personalizada",
    causaRaiz: "Causa raíz de prueba",
    fechaDetectado: "2026-12-28",
    hoyIso: "2026-12-29",
    entidadDetecta: "Persona",
    detectadoPor: "Persona Prueba01",
    responsablesAutorizados: ["Persona Prueba01", "Persona Prueba02"],
    suministradoresEdicion: ["Empresa Prueba A"],
    plazo: "Medio",
    coste: "Medio",
    calidad: "Medio",
    vulnerabilidad: "Medio",
    mitigacion: "Reducir",
    origen: "Ejecución",
    codRiesgoBiblioteca: "BIB-001",
    itemBiblioteca: {
      codigo: "BIB-001",
      descripcion: "Retraso en la entrega de componentes de terceros",
    },
    idRiesgoPrincipal: null,
    riesgosMismaEdicionIds: new Set<number>([10]),
    padrePorId: new Map<number, number | null>([[10, null]]),
    riesgosExistentesEdicion: [
      { idRiesgo: 10, descripcion: "Otro riesgo existente", causaRaiz: "Otra causa" },
    ],
    ofertasNoTrasladadas: [
      { descripcion: "Riesgo oferta descartado", causaRaiz: "Causa oferta descartada" },
    ],
    matrizValoracion: MATRIZ,
    priorizacion: null,
    priorizacionAnterior: null,
    totalNoRetirados: 1,
    priorizacionesUsadasPorOtros: [1],
  });

  it("bloquea descripcion al valor de biblioteca para código normal y calcula bump Medio/Medio/Medio -> Alto", () => {
    const res = validarRiesgo(base());
    expect(res.ok).toBe(true);
    expect(res.descripcionResuelta).toBe("Retraso en la entrega de componentes de terceros");
    expect(res.impactoGlobal).toBe("Alto");
    expect(res.valoracion).toBe("Alto");
  });

  it("desbloquea descripción con R-PR-30 y exige causa raíz", () => {
    const res = validarRiesgo({
      ...base(),
      codRiesgoBiblioteca: "R-PR-30",
      itemBiblioteca: null,
      descripcion: "Descripción libre para retipificar",
    });
    expect(res.ok).toBe(true);
    expect(res.descripcionResuelta).toBe("Descripción libre para retipificar");

    const sinCausa = validarRiesgo({ ...base(), causaRaiz: "" });
    expect(sinCausa.ok).toBe(false);
    expect(sinCausa.errores.join(" ")).toContain("causa raíz");
  });

  it("solo admite las cuatro estrategias de mitigación", () => {
    for (const mitigacion of ["Aceptar", "Evitar", "Reducir", "Transferir"]) {
      expect(validarRiesgo({ ...base(), mitigacion }).ok, mitigacion).toBe(true);
    }
    for (const mitigacion of ["Mitigar", ""]) {
      expect(validarRiesgo({ ...base(), mitigacion }), mitigacion).toMatchObject({
        ok: false,
        estadoHttp: 400,
      });
    }
  });

  it("prohíbe a Técnico crear un riesgo con origen Oferta (403)", () => {
    const res = validarRiesgo({ ...base(), esTecnico: true, origen: "Oferta" });
    expect(res.ok).toBe(false);
    expect(res.estadoHttp).toBe(403);
  });

  it("rechaza fecha futura y detectadoPor fuera de responsables o suministradores", () => {
    const futuro = validarRiesgo({ ...base(), fechaDetectado: "2026-12-30" });
    expect(futuro.ok).toBe(false);
    expect(futuro.errores.join(" ")).toContain("posterior a la fecha actual");

    const personaAjena = validarRiesgo({ ...base(), detectadoPor: "Persona Prueba99" });
    expect(personaAjena.ok).toBe(false);

    const empresaOk = validarRiesgo({
      ...base(),
      entidadDetecta: "Empresa",
      detectadoPor: "Empresa Prueba A",
    });
    expect(empresaOk.ok).toBe(true);

    const empresaAjena = validarRiesgo({
      ...base(),
      entidadDetecta: "Empresa",
      detectadoPor: "Empresa Inexistente",
    });
    expect(empresaAjena.ok).toBe(false);
  });

  it("al editar, solo compara con otros riesgos si cambian la descripción o la causa raíz", () => {
    const { itemBiblioteca, causaRaiz } = base();
    const duplicado = { idRiesgo: 10, descripcion: itemBiblioteca.descripcion, causaRaiz };
    const editar = (causaRaizAnterior: string) =>
      validarRiesgo({
        ...base(),
        esCreacion: false,
        idRiesgoActual: 11,
        descripcionAnterior: itemBiblioteca.descripcion,
        causaRaizAnterior,
        riesgosExistentesEdicion: [duplicado],
      });
    expect(editar(causaRaiz).ok).toBe(true);
    expect(editar("Otra causa").estadoHttp).toBe(409);
  });

  it("dice por qué no se puede guardar un riesgo en aceptación o en retirada", () => {
    expect(motivoEstadoNoGuardable("Detectado", "Activo")).toBeNull();
    expect(motivoEstadoNoGuardable("Aceptado")).toBeNull();
    for (const [anterior, texto] of [
      ["Incompleto", "grabar primero los datos"],
      ["RetiradoSinVisar", "en fase de ser retirado"],
      ["Materializado", "está materializado"],
      ["Detectado", "no se ha justificado"],
    ]) {
      expect(motivoEstadoNoGuardable("AceptadoSinJustificar", anterior)).toContain(texto);
    }
    expect(motivoEstadoNoGuardable("RetiradoSinVisar")).toContain("Calidad");
  });

  it("valida unicidad con biblioteca (descripcion + causaRaiz) y sin biblioteca (solo descripcion)", () => {
    const dupConBib = validarRiesgo({
      ...base(),
      codRiesgoBiblioteca: "R-PR-30",
      itemBiblioteca: null,
      descripcion: "Riesgo oferta descartado",
      causaRaiz: "Causa oferta descartada",
    });
    expect(dupConBib.ok).toBe(false);
    expect(dupConBib.estadoHttp).toBe(409);

    const mismoDescDistintaCausaConBib = validarRiesgo({
      ...base(),
      codRiesgoBiblioteca: "R-PR-30",
      itemBiblioteca: null,
      descripcion: "Otro riesgo existente",
      causaRaiz: "Causa distinta",
    });
    expect(mismoDescDistintaCausaConBib.ok).toBe(true);

    const dupSinBib = validarRiesgo({
      ...base(),
      requiereRiesgoDeBiblioteca: false,
      codRiesgoBiblioteca: null,
      itemBiblioteca: null,
      descripcion: "Otro riesgo existente",
      causaRaiz: "",
    });
    expect(dupSinBib.ok).toBe(false);
    expect(dupSinBib.estadoHttp).toBe(409);
  });
});

describe("evaluarEliminacionRiesgo (GR-067)", () => {
  const todoOk = {
    esEdicionActiva: true,
    usuarioAutorizado: true,
    haNacidoEnEstaEdicion: true,
    provieneDeRiesgoExterno: false,
    tieneRiesgosSecundarios: false,
  };

  it("permite borrar solo cuando se cumplen las cinco condiciones", () => {
    expect(evaluarEliminacionRiesgo(todoOk).permitido).toBe(true);
    expect(evaluarEliminacionRiesgo({ ...todoOk, usuarioAutorizado: false }).estadoHttp).toBe(403);
    expect(evaluarEliminacionRiesgo({ ...todoOk, esEdicionActiva: false }).estadoHttp).toBe(409);
    expect(evaluarEliminacionRiesgo({ ...todoOk, haNacidoEnEstaEdicion: false }).estadoHttp).toBe(
      409,
    );
    expect(evaluarEliminacionRiesgo({ ...todoOk, provieneDeRiesgoExterno: true }).estadoHttp).toBe(
      409,
    );
    expect(evaluarEliminacionRiesgo({ ...todoOk, tieneRiesgosSecundarios: true }).estadoHttp).toBe(
      409,
    );
  });
});

describe("calcularFechaMaxProximaPublicacion (GR-153)", () => {
  it("omite recálculo si el proyecto está cerrado (fechaCierre informada)", () => {
    expect(
      calcularFechaMaxProximaPublicacion({
        fechaCierre: "2026-12-01",
        fechaRegistroInicial: "2026-11-01",
        fechaUltimaPublicacion: "2026-11-15",
        fechaPrevistaCierre: "2027-06-01",
        fechaUltimoCambio: "2026-12-29",
        hoyIso: "2026-12-29",
      }),
    ).toBeNull();
  });

  it("sin edición publicada devuelve max(fechaRegistro + 7d, hoy + 7d)", () => {
    expect(
      calcularFechaMaxProximaPublicacion({
        fechaCierre: null,
        fechaRegistroInicial: "2026-12-26",
        fechaUltimaPublicacion: null,
        fechaPrevistaCierre: "2027-06-01",
        fechaUltimoCambio: "2026-12-29",
        hoyIso: "2026-12-29",
      }),
    ).toBe("2027-01-02");

    expect(
      calcularFechaMaxProximaPublicacion({
        fechaCierre: null,
        fechaRegistroInicial: "2026-11-01",
        fechaUltimaPublicacion: null,
        fechaPrevistaCierre: "2027-06-01",
        fechaUltimoCambio: "2026-12-29",
        hoyIso: "2026-12-29",
      }),
    ).toBe("2027-01-05");
  });

  it("con edición publicada toma el mínimo entre +3 meses, cierrePrevisto + 15d y ultimoCambio + 7d", () => {
    // ultimoCambio + 7d = 2027-01-05 (wins).
    expect(
      calcularFechaMaxProximaPublicacion({
        fechaCierre: null,
        fechaRegistroInicial: "2026-08-01",
        fechaUltimaPublicacion: "2026-11-30", // +3m -> 2027-02-28
        fechaPrevistaCierre: "2027-06-01", // +15d -> 2027-06-16
        fechaUltimoCambio: "2026-12-29", // +7d -> 2027-01-05
        hoyIso: "2026-12-29",
      }),
    ).toBe("2027-01-05");

    // ultimaPublicacion + 3m = 2027-02-28 (wins when cambio is null and cierrePrevisto is later).
    expect(
      calcularFechaMaxProximaPublicacion({
        fechaCierre: null,
        fechaRegistroInicial: "2026-08-01",
        fechaUltimaPublicacion: "2026-11-30",
        fechaPrevistaCierre: "2027-06-01",
        fechaUltimoCambio: null,
        hoyIso: "2026-12-29",
      }),
    ).toBe("2027-02-28");

    // cierrePrevisto + 15d = 2026-12-25 (wins).
    expect(
      calcularFechaMaxProximaPublicacion({
        fechaCierre: null,
        fechaRegistroInicial: "2026-08-01",
        fechaUltimaPublicacion: "2026-11-30",
        fechaPrevistaCierre: "2026-12-10",
        fechaUltimoCambio: "2026-12-29",
        hoyIso: "2026-12-29",
      }),
    ).toBe("2026-12-25");
  });
});
