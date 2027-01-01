import { describe, expect, it } from "vitest";
import {
  ERROR_EDICION_NO_ACTIVA_EDITAR,
  ERROR_NO_PUBLICADA_REABRIR,
  ERROR_NO_ULTIMA_REABRIR,
  ERROR_PRIMERA_EDICION,
  ERROR_SOLO_ULTIMA_SIN_PUBLICAR,
  evaluarEdicionMarcaUltimaPublicacion,
  evaluarEliminacionEdicion,
  evaluarReaperturaEdicion,
  SIN_AUTORIZACION_PROYECTO,
  SOLO_CALIDAD_ELIMINAR_EDICION,
  SOLO_CALIDAD_REABRIR,
  SOLO_VER_COMO_EDICION,
  ULTIMA_MARCA_NO_ACTIVA,
  ULTIMA_MARCA_PROPUESTA,
  ULTIMA_MARCA_SOLO_TECNICO,
  validarMetadatosEdicion,
  valorPropuestaUltimaEdicionSql,
} from "../src/server/ediciones-escritura-logica.js";
import { evaluarPublicabilidadPlan } from "../src/server/publicabilidad.js";
import { calcularFechaMaxProximaPublicacion } from "../src/server/riesgos-logica.js";

describe("regla E04-7 (4608419): marca ¿Es última publicación?", () => {
  it("codifica Sí/No como -1/0 para PostgreSQL", () => {
    expect(valorPropuestaUltimaEdicionSql(true)).toBe(-1);
    expect(valorPropuestaUltimaEdicionSql(false)).toBe(0);
  });

  it("permite el cambio solo a Técnico autorizado en edición activa y sin propuesta", () => {
    expect(
      evaluarEdicionMarcaUltimaPublicacion({
        rol: "tecnico",
        verComo: false,
        permitidoEnProyecto: true,
        esActiva: true,
        hayPropuesta: false,
      }),
    ).toEqual({ permitido: true });
  });

  it("rechaza con 403 a Calidad, Administrador, Ver como y Técnico no autorizado", () => {
    expect(
      evaluarEdicionMarcaUltimaPublicacion({
        rol: "calidad",
        verComo: false,
        permitidoEnProyecto: true,
        esActiva: true,
        hayPropuesta: false,
      }),
    ).toEqual({ permitido: false, codigo: 403, motivo: ULTIMA_MARCA_SOLO_TECNICO });

    expect(
      evaluarEdicionMarcaUltimaPublicacion({
        rol: "administrador",
        verComo: false,
        permitidoEnProyecto: true,
        esActiva: true,
        hayPropuesta: false,
      }),
    ).toEqual({ permitido: false, codigo: 403, motivo: ULTIMA_MARCA_SOLO_TECNICO });

    expect(
      evaluarEdicionMarcaUltimaPublicacion({
        rol: "tecnico",
        verComo: true,
        permitidoEnProyecto: true,
        esActiva: true,
        hayPropuesta: false,
      }),
    ).toEqual({ permitido: false, codigo: 403, motivo: SOLO_VER_COMO_EDICION });

    expect(
      evaluarEdicionMarcaUltimaPublicacion({
        rol: "tecnico",
        verComo: false,
        permitidoEnProyecto: false,
        esActiva: true,
        hayPropuesta: false,
      }),
    ).toEqual({ permitido: false, codigo: 403, motivo: SIN_AUTORIZACION_PROYECTO });
  });

  it("rechaza con 409 cuando la edición no está activa o ya está propuesta para publicación", () => {
    expect(
      evaluarEdicionMarcaUltimaPublicacion({
        rol: "tecnico",
        verComo: false,
        permitidoEnProyecto: true,
        esActiva: false,
        hayPropuesta: false,
      }),
    ).toEqual({ permitido: false, codigo: 409, motivo: ULTIMA_MARCA_NO_ACTIVA });

    expect(
      evaluarEdicionMarcaUltimaPublicacion({
        rol: "tecnico",
        verComo: false,
        permitidoEnProyecto: true,
        esActiva: true,
        hayPropuesta: true,
      }),
    ).toEqual({ permitido: false, codigo: 409, motivo: ULTIMA_MARCA_PROPUESTA });
  });

  it("en modo cierre (esUltimaEdicion = true) dispensa la exigencia de acciones en planes", () => {
    expect(
      evaluarPublicabilidadPlan({
        publicada: false,
        tipo: "PM",
        estadoRiesgo: "Detectado",
        riesgoRetirado: false,
        totalAcciones: 0,
        esUltimaEdicion: true,
      }),
    ).toEqual({ incompleto: false, motivo: null });
  });
});

describe("validación de metadatos de edición (Edicion.MotivoNoOK)", () => {
  it("acepta firmas válidas distintas y fecha ISO opcional", () => {
    expect(
      validarMetadatosEdicion({
        esActiva: true,
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
        fechaMaxProximaPublicacion: "2027-03-15",
      }),
    ).toEqual({ ok: true, codigo: null, errores: [] });
  });

  it("rechaza edición no activa con 409 y elaborado === revisado o fecha inválida con 400", () => {
    expect(
      validarMetadatosEdicion({
        esActiva: false,
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
      }),
    ).toEqual({ ok: false, codigo: 409, errores: [ERROR_EDICION_NO_ACTIVA_EDITAR] });

    const mismo = validarMetadatosEdicion({
      esActiva: true,
      elaborado: "Persona Prueba01",
      revisado: " persona prueba01 ",
      aprobado: "Persona Prueba04",
    });
    expect(mismo.ok).toBe(false);
    expect(mismo.codigo).toBe(400);
    expect(mismo.errores[0]).toContain("elabora");

    const fechaMala = validarMetadatosEdicion({
      esActiva: true,
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba04",
      fechaMaxProximaPublicacion: "2027-02-30",
    });
    expect(fechaMala.ok).toBe(false);
    expect(fechaMala.codigo).toBe(400);
  });
});

describe("GR-062: elegibilidad de reapertura de última edición publicada", () => {
  it("permite reabrir solo a Calidad/Admin sobre la última edición publicada", () => {
    expect(
      evaluarReaperturaEdicion({
        rol: "calidad",
        verComo: false,
        esPublicada: true,
        esUltimaEdicion: true,
      }),
    ).toEqual({ permitido: true });

    expect(
      evaluarReaperturaEdicion({
        rol: "administrador",
        verComo: false,
        esPublicada: true,
        esUltimaEdicion: true,
      }),
    ).toEqual({ permitido: true });
  });

  it("rechaza Técnico (403), Ver como (403), no publicada (409) y no última edición (409)", () => {
    expect(
      evaluarReaperturaEdicion({
        rol: "tecnico",
        verComo: false,
        esPublicada: true,
        esUltimaEdicion: true,
      }),
    ).toEqual({ permitido: false, codigo: 403, motivo: SOLO_CALIDAD_REABRIR });

    expect(
      evaluarReaperturaEdicion({
        rol: "calidad",
        verComo: true,
        esPublicada: true,
        esUltimaEdicion: true,
      }),
    ).toEqual({ permitido: false, codigo: 403, motivo: SOLO_VER_COMO_EDICION });

    expect(
      evaluarReaperturaEdicion({
        rol: "calidad",
        verComo: false,
        esPublicada: false,
        esUltimaEdicion: true,
      }),
    ).toEqual({ permitido: false, codigo: 409, motivo: ERROR_NO_PUBLICADA_REABRIR });

    expect(
      evaluarReaperturaEdicion({
        rol: "calidad",
        verComo: false,
        esPublicada: true,
        esUltimaEdicion: false,
      }),
    ).toEqual({ permitido: false, codigo: 409, motivo: ERROR_NO_ULTIMA_REABRIR });
  });
});

describe("GR-063: elegibilidad de eliminación de edición activa", () => {
  it("permite eliminar solo a Calidad/Admin sobre la última edición sin publicar distinta de la primera", () => {
    expect(
      evaluarEliminacionEdicion({
        rol: "calidad",
        verComo: false,
        esActiva: true,
        esPrimeraEdicion: false,
      }),
    ).toEqual({ permitido: true });
  });

  it("rechaza Técnico (403), Ver como (403), primera edición (409) y edición no activa (409)", () => {
    expect(
      evaluarEliminacionEdicion({
        rol: "tecnico",
        verComo: false,
        esActiva: true,
        esPrimeraEdicion: false,
      }),
    ).toEqual({ permitido: false, codigo: 403, motivo: SOLO_CALIDAD_ELIMINAR_EDICION });

    expect(
      evaluarEliminacionEdicion({
        rol: "calidad",
        verComo: true,
        esActiva: true,
        esPrimeraEdicion: false,
      }),
    ).toEqual({ permitido: false, codigo: 403, motivo: SOLO_VER_COMO_EDICION });

    expect(
      evaluarEliminacionEdicion({
        rol: "calidad",
        verComo: false,
        esActiva: true,
        esPrimeraEdicion: true,
      }),
    ).toEqual({ permitido: false, codigo: 409, motivo: ERROR_PRIMERA_EDICION });

    expect(
      evaluarEliminacionEdicion({
        rol: "calidad",
        verComo: false,
        esActiva: false,
        esPrimeraEdicion: false,
      }),
    ).toEqual({ permitido: false, codigo: 409, motivo: ERROR_SOLO_ULTIMA_SIN_PUBLICAR });
  });
});

describe("calcularFechaMaxProximaPublicacion", () => {
  it("usa hoy+7d cuando no hay edición publicada y registro+7d ya ha pasado", () => {
    expect(
      calcularFechaMaxProximaPublicacion({
        fechaCierre: null,
        fechaRegistroInicial: "2026-08-01",
        fechaUltimaPublicacion: null,
        fechaPrevistaCierre: "2027-08-01",
        fechaUltimoCambio: null,
        hoyIso: "2026-12-29",
      }),
    ).toBe("2027-01-05");
  });

  it("elige la menor entre ultimaPublicacion+3m, fechaPrevistaCierre+15d y ultimoCambio+7d", () => {
    expect(
      calcularFechaMaxProximaPublicacion({
        fechaCierre: null,
        fechaRegistroInicial: "2026-01-01",
        fechaUltimaPublicacion: "2026-08-31",
        fechaPrevistaCierre: "2027-06-01",
        fechaUltimoCambio: null,
        hoyIso: "2026-12-29",
      }),
    ).toBe("2026-11-30");

    expect(
      calcularFechaMaxProximaPublicacion({
        fechaCierre: null,
        fechaRegistroInicial: "2026-01-01",
        fechaUltimaPublicacion: "2026-11-01",
        fechaPrevistaCierre: "2027-01-10",
        fechaUltimoCambio: null,
        hoyIso: "2026-12-29",
      }),
    ).toBe("2027-01-25");
  });
});
