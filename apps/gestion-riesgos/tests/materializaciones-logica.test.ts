import { describe, expect, it } from "vitest";
import {
  clasificarDecisionNc,
  encontrarUltimaMaterializacionVigente,
  esSecuenciaAlternanteValida,
  estaPendienteDecisionNc,
  normalizarParaNc,
  planContingenciaPreseleccionado,
  resolverIdInicialDecision,
  validarDecisionNc,
  validarEdicionMaterializacionVigente,
  validarMaterializacionRiesgo,
  validarPlanContingenciaDeRiesgo,
  validarQuitarMaterializacion,
  verificarAlternanciaNuevaFila,
} from "../src/server/materializaciones-logica.js";

const HOY = "2026-12-30";

describe("invariante de alternancia de materializaciones (RiesgoMaterializacion.cls:449-473)", () => {
  it("exige que la primera fila sea 'Sí' y alterna estrictamente 'Sí'/'No'", () => {
    expect(esSecuenciaAlternanteValida([])).toBe(true);
    expect(
      esSecuenciaAlternanteValida([
        { id: 1, fecha: "2026-11-01", esMaterializacion: true },
        { id: 2, fecha: "2026-11-10", esMaterializacion: false },
        { id: 3, fecha: "2026-12-01", esMaterializacion: true },
      ]),
    ).toBe(true);

    // First row cannot be 'No'
    expect(
      esSecuenciaAlternanteValida([{ id: 1, fecha: "2026-11-01", esMaterializacion: false }]),
    ).toBe(false);

    // Two consecutive 'Sí' rows violate invariant
    expect(
      esSecuenciaAlternanteValida([
        { id: 1, fecha: "2026-11-01", esMaterializacion: true },
        { id: 2, fecha: "2026-11-05", esMaterializacion: true },
      ]),
    ).toBe(false);

    // Checks appending a new row
    expect(verificarAlternanciaNuevaFila([], true)).toBe(true);
    expect(verificarAlternanciaNuevaFila([], false)).toBe(false);
    expect(
      verificarAlternanciaNuevaFila(
        [{ id: 1, fecha: "2026-11-01", esMaterializacion: true }],
        false,
      ),
    ).toBe(true);
    expect(
      verificarAlternanciaNuevaFila(
        [{ id: 1, fecha: "2026-11-01", esMaterializacion: true }],
        true,
      ),
    ).toBe(false);
    expect(
      verificarAlternanciaNuevaFila(
        [
          { id: 1, fecha: "2026-11-01", esMaterializacion: true },
          { id: 2, fecha: "2026-11-10", esMaterializacion: false },
        ],
        true,
      ),
    ).toBe(true);
  });
});

describe("MatDecision_ResolverIDInicial (GR-086, #384/#385)", () => {
  it("prioriza idMat solicitado válido, ignora filas sintéticas id==null y 'No', luego primera pendiente y si no primera persistida", () => {
    const filas = [
      // Synthetic fallback row (id: null) must be ignored
      { id: null, fecha: "2026-10-01", esMaterializacion: true, paraNc: null, fechaDecision: null },
      // First persisted 'Sí', already decided
      {
        id: 10,
        fecha: "2026-11-01",
        esMaterializacion: true,
        paraNc: "No",
        fechaDecision: "2026-11-02",
      },
      // Re-enablement 'No' row must be ignored
      { id: 11, fecha: "2026-11-10", esMaterializacion: false, paraNc: null, fechaDecision: null },
      // Second persisted 'Sí', undecided (fechadecison NULL)
      { id: 12, fecha: "2026-12-01", esMaterializacion: true, paraNc: "No", fechaDecision: null },
      // Third persisted 'Sí', undecided (paranc NULL)
      { id: 13, fecha: "2026-12-15", esMaterializacion: true, paraNc: null, fechaDecision: null },
    ];

    // Valid requested idMat wins
    expect(resolverIdInicialDecision(filas, 10)).toBe(10);
    expect(resolverIdInicialDecision(filas, 13)).toBe(13);

    // Requesting a 'No' row or unknown id falls back to first undecided persisted 'Sí' (12)
    expect(resolverIdInicialDecision(filas, 11)).toBe(12);
    expect(resolverIdInicialDecision(filas, 999)).toBe(12);
    expect(resolverIdInicialDecision(filas, null)).toBe(12);

    // When all persisted 'Sí' rows are decided, falls back to first chronological persisted 'Sí' (10)
    const todasDecididas = [
      {
        id: 10,
        fecha: "2026-11-01",
        esMaterializacion: true,
        paraNc: "No",
        fechaDecision: "2026-11-02",
      },
      {
        id: 12,
        fecha: "2026-12-01",
        esMaterializacion: true,
        paraNc: "Sí",
        fechaDecision: "2026-12-03",
      },
    ];
    expect(resolverIdInicialDecision(todasDecididas)).toBe(10);

    // Only synthetic / 'No' rows -> null
    expect(
      resolverIdInicialDecision([
        { id: null, fecha: "2026-10-01", esMaterializacion: true },
        { id: 2, fecha: "2026-10-05", esMaterializacion: false },
      ]),
    ).toBeNull();
  });

  it("clasifica correctamente estados de decisión y pendientes", () => {
    expect(normalizarParaNc("Sí")).toBe("Sí");
    expect(normalizarParaNc("si")).toBe("Sí");
    expect(normalizarParaNc("No")).toBe("No");
    expect(normalizarParaNc("")).toBeNull();

    expect(estaPendienteDecisionNc({ paraNc: null, fechaDecision: null })).toBe(true);
    expect(estaPendienteDecisionNc({ paraNc: "No", fechaDecision: null })).toBe(true);
    expect(estaPendienteDecisionNc({ paraNc: "", fechaDecision: "2026-12-20" })).toBe(true);
    expect(estaPendienteDecisionNc({ paraNc: "No", fechaDecision: "2026-12-20" })).toBe(false);

    expect(clasificarDecisionNc({ paraNc: null, idNc: null, fechaDecision: null })).toBe(
      "pendiente",
    );
    expect(clasificarDecisionNc({ paraNc: "No", idNc: null, fechaDecision: "2026-12-20" })).toBe(
      "no-nc",
    );
    expect(clasificarDecisionNc({ paraNc: "Sí", idNc: 42, fechaDecision: "2026-12-20" })).toBe(
      "vinculada",
    );
  });
});

describe("validación de materialización, edición vigente, plan de contingencia y habilitación", () => {
  it("preselecciona plan de contingencia automáticamente solo cuando hay exactamente uno", () => {
    expect(planContingenciaPreseleccionado([])).toBeNull();
    expect(planContingenciaPreseleccionado([51])).toBe(51);
    expect(planContingenciaPreseleccionado([51, 52])).toBeNull();

    expect(validarPlanContingenciaDeRiesgo(null, [51])).toEqual({ ok: true });
    expect(validarPlanContingenciaDeRiesgo(51, [51, 52])).toEqual({ ok: true });
    expect(validarPlanContingenciaDeRiesgo(99, [51, 52])).toMatchObject({
      ok: false,
      estadoHttp: 400,
    });
  });

  it("valida materializar riesgo: rechaza aceptación, retirada, ya materializado, fecha inválida/futura y PC ajeno", () => {
    const base = {
      enEstadoAceptacion: false,
      enEstadoRetirada: false,
      esMaterializado: false,
      filasExistentes: [],
      fecha: "2026-12-28",
      hoyIso: HOY,
      idPlanContingencia: 10,
      planesContingenciaValidosIds: [10],
    };

    expect(validarMaterializacionRiesgo(base)).toEqual({ ok: true });
    expect(validarMaterializacionRiesgo({ ...base, enEstadoAceptacion: true })).toMatchObject({
      ok: false,
      estadoHttp: 409,
    });
    expect(validarMaterializacionRiesgo({ ...base, enEstadoRetirada: true })).toMatchObject({
      ok: false,
      estadoHttp: 409,
    });
    expect(validarMaterializacionRiesgo({ ...base, esMaterializado: true })).toMatchObject({
      ok: false,
      estadoHttp: 409,
    });
    expect(validarMaterializacionRiesgo({ ...base, fecha: "2026-02-30" })).toMatchObject({
      ok: false,
      estadoHttp: 400,
    });
    expect(validarMaterializacionRiesgo({ ...base, fecha: "2026-12-31" })).toMatchObject({
      ok: false,
      estadoHttp: 400,
    });
    expect(validarMaterializacionRiesgo({ ...base, idPlanContingencia: 777 })).toMatchObject({
      ok: false,
      estadoHttp: 400,
    });
  });

  it("solo permite editar la fila 'Sí' más reciente (ORDER BY fecha DESC, id DESC LIMIT 1)", () => {
    const filas = [
      { id: 1, fecha: "2026-11-01", esMaterializacion: true },
      { id: 2, fecha: "2026-11-15", esMaterializacion: false },
      { id: 3, fecha: "2026-12-10", esMaterializacion: true },
    ];
    expect(encontrarUltimaMaterializacionVigente(filas)?.id).toBe(3);

    expect(
      validarEdicionMaterializacionVigente({
        filasExistentes: filas,
        idMatObjetivo: 3,
        fecha: "2026-12-12",
        hoyIso: HOY,
        idPlanContingencia: 10,
        planesContingenciaValidosIds: [10],
      }),
    ).toEqual({ ok: true });

    // Editing older 'Sí' row (1) or 'No' row (2) -> 409
    expect(
      validarEdicionMaterializacionVigente({
        filasExistentes: filas,
        idMatObjetivo: 1,
        fecha: "2026-12-12",
        hoyIso: HOY,
        idPlanContingencia: null,
        planesContingenciaValidosIds: [10],
      }),
    ).toMatchObject({ ok: false, estadoHttp: 409 });

    expect(
      validarEdicionMaterializacionVigente({
        filasExistentes: filas,
        idMatObjetivo: 2,
        fecha: "2026-12-12",
        hoyIso: HOY,
        idPlanContingencia: null,
        planesContingenciaValidosIds: [10],
      }),
    ).toMatchObject({ ok: false, estadoHttp: 409 });
  });

  it("valida quitar materialización y transiciones de decisión NC", () => {
    expect(
      validarQuitarMaterializacion({
        esMaterializado: false,
        filasExistentes: [],
      }),
    ).toMatchObject({ ok: false, estadoHttp: 409 });

    expect(
      validarQuitarMaterializacion({
        esMaterializado: true,
        filasExistentes: [{ id: 1, fecha: "2026-12-10", esMaterializacion: true }],
      }),
    ).toEqual({ ok: true });

    expect(
      validarQuitarMaterializacion({
        esMaterializado: true,
        filasExistentes: [
          { id: 1, fecha: "2026-12-10", esMaterializacion: true },
          { id: 2, fecha: "2026-12-12", esMaterializacion: false },
        ],
      }),
    ).toMatchObject({ ok: false, estadoHttp: 409 });

    // Decision NC validation
    expect(
      validarDecisionNc({
        filaObjetivo: undefined,
        body: { accion: "no-nc" },
        ncExiste: false,
      }),
    ).toMatchObject({ ok: false, estadoHttp: 404 });

    expect(
      validarDecisionNc({
        filaObjetivo: { id: 2, esMaterializacion: false },
        body: { accion: "no-nc" },
        ncExiste: false,
      }),
    ).toMatchObject({ ok: false, estadoHttp: 400 });

    expect(
      validarDecisionNc({
        filaObjetivo: { id: 1, esMaterializacion: true },
        body: { accion: "vincular-nc", idNc: 42 },
        ncExiste: false,
      }),
    ).toMatchObject({ ok: false, estadoHttp: 400 });

    expect(
      validarDecisionNc({
        filaObjetivo: { id: 1, esMaterializacion: true },
        body: { accion: "vincular-nc", idNc: 42 },
        ncExiste: true,
      }),
    ).toEqual({ ok: true });

    expect(
      validarDecisionNc({
        filaObjetivo: { id: 1, esMaterializacion: true },
        body: { accion: "revocar" },
        ncExiste: false,
      }),
    ).toEqual({ ok: true });
  });
});
