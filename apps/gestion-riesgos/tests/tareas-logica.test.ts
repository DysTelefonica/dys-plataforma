import { describe, expect, it } from "vitest";
import {
  construirBandejaCalidad,
  construirBandejaTecnico,
  diferenciaDias,
  type FilaEdicionTarea,
  type FilaMaterializacionTarea,
  type FilaRiesgoTarea,
  hoyEnMadrid,
  resumirTareas,
} from "../src/server/tareas-logica.js";

const HOY = "2026-12-29";

function edicionBase(overrides: Partial<FilaEdicionTarea> = {}): FilaEdicionTarea {
  return {
    idProyecto: 1,
    proyecto: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto Prueba Uno",
    responsableCalidad: "Persona Prueba03",
    fechaCierreProyecto: null,
    fechaMaxProximaPublicacionProyecto: null,
    idEdicion: 10,
    edicion: 2,
    fechaPublicacion: null,
    fechaMaxProximaPublicacionEdicion: null,
    fechaPreparadaParaPublicar: null,
    usuarioProponePublicar: null,
    propuestaRechazadaFecha: null,
    propuestaRechazadaMotivo: null,
    ...overrides,
  };
}

function riesgoBase(overrides: Partial<FilaRiesgoTarea> = {}): FilaRiesgoTarea {
  return {
    idProyecto: 1,
    proyecto: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto Prueba Uno",
    responsableCalidad: "Persona Prueba03",
    fechaCierreProyecto: null,
    idEdicion: 10,
    edicion: 2,
    fechaPublicacion: null,
    idRiesgo: 100,
    codigoRiesgo: "R001",
    descripcion: "Riesgo de prueba",
    mitigacion: "Mitigar",
    codRiesgoBiblioteca: "BIB-001",
    fechaJustificacionAceptacion: null,
    fechaAprobacionAceptacion: null,
    fechaRechazoAceptacion: null,
    fechaJustificacionRetiro: null,
    fechaAprobacionRetiro: null,
    fechaRechazoRetiro: null,
    ...overrides,
  };
}

function materializacionBase(
  overrides: Partial<FilaMaterializacionTarea> = {},
): FilaMaterializacionTarea {
  return {
    idMaterializacion: 500,
    idProyecto: 1,
    proyecto: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto Prueba Uno",
    responsableCalidad: "Persona Prueba03",
    fechaCierreProyecto: null,
    idEdicion: 10,
    edicion: 2,
    fechaPublicacion: null,
    idRiesgo: 100,
    codigoRiesgo: "R001",
    fechaMaterializacion: "2026-12-20",
    estado: "Pendiente",
    idNc: null,
    paraNc: null,
    fechaAprobacionAceptacion: null,
    fechaRetirado: null,
    ...overrides,
  };
}

describe("diferenciaDias y hoyEnMadrid", () => {
  it("calcula la diferencia exacta en días entre fechas ISO en los límites", () => {
    expect(diferenciaDias("2026-12-28", HOY)).toBe(-1);
    expect(diferenciaDias("2026-12-29", HOY)).toBe(0);
    expect(diferenciaDias("2026-12-30", HOY)).toBe(1);
    expect(diferenciaDias("2027-01-13", HOY)).toBe(15);
    expect(diferenciaDias("2027-01-14", HOY)).toBe(16);
    expect(diferenciaDias(null, HOY)).toBeNull();
  });

  it("formatea la fecha actual en zona Europe/Madrid como YYYY-MM-DD", () => {
    // 2026-12-29T23:30:00Z is 2026-12-30 00:30 in Europe/Madrid (UTC+1)
    expect(hoyEnMadrid(new Date("2026-12-29T23:30:00Z"))).toBe("2026-12-30");
    expect(hoyEnMadrid(new Date("2026-12-29T12:00:00Z"))).toBe("2026-12-29");
  });
});

describe("bandeja de Técnico (4 categorías rc1)", () => {
  it("clasifica correctamente las 4 categorías, límites de días y rutas de destino", () => {
    const ediciones: FilaEdicionTarea[] = [
      // Día -1 (caducada sin propuesta) -> entra en cat 1 y cuenta como urgente
      edicionBase({ idEdicion: 11, edicion: 1, fechaMaxProximaPublicacionEdicion: "2026-12-28" }),
      // Día 0 -> entra en cat 1 y cuenta como urgente
      edicionBase({ idEdicion: 12, edicion: 2, fechaMaxProximaPublicacionEdicion: "2026-12-29" }),
      // Día 15 -> entra en cat 1 (límite inclusivo)
      edicionBase({ idEdicion: 13, edicion: 3, fechaMaxProximaPublicacionEdicion: "2027-01-13" }),
      // Día 16 -> NO entra en cat 1
      edicionBase({ idEdicion: 14, edicion: 4, fechaMaxProximaPublicacionEdicion: "2027-01-14" }),
      // Ya propuesta -> NO entra en cat 1
      edicionBase({
        idEdicion: 15,
        edicion: 5,
        fechaMaxProximaPublicacionEdicion: "2026-12-30",
        fechaPreparadaParaPublicar: "2026-12-25",
      }),
      // Rechazada por Calidad -> entra en cat 2, NO en cat 1
      edicionBase({
        idEdicion: 16,
        edicion: 6,
        fechaMaxProximaPublicacionEdicion: "2026-12-30",
        propuestaRechazadaFecha: "2026-12-27",
        propuestaRechazadaMotivo: "Falta evidencia de suministrador",
      }),
      // Cerrada o publicada -> ignoradas
      edicionBase({
        idEdicion: 17,
        fechaCierreProyecto: "2026-12-01",
        fechaMaxProximaPublicacionEdicion: "2026-12-28",
      }),
      edicionBase({
        idEdicion: 18,
        fechaPublicacion: "2026-12-20",
        propuestaRechazadaFecha: "2026-12-19",
      }),
    ];

    const riesgos: FilaRiesgoTarea[] = [
      // Cat 3: aceptado rechazado
      riesgoBase({
        idRiesgo: 201,
        codigoRiesgo: "R001",
        mitigacion: "Aceptar",
        fechaJustificacionAceptacion: "2026-12-10",
        fechaRechazoAceptacion: "2026-12-12",
      }),
      // No entra en cat 3 si mitigacion != 'Aceptar'
      riesgoBase({
        idRiesgo: 202,
        codigoRiesgo: "R002",
        mitigacion: "Mitigar",
        fechaJustificacionAceptacion: "2026-12-10",
        fechaRechazoAceptacion: "2026-12-12",
      }),
      // Cat 4: retirado rechazado
      riesgoBase({
        idRiesgo: 203,
        codigoRiesgo: "R003",
        fechaJustificacionRetiro: "2026-12-15",
        fechaRechazoRetiro: "2026-12-18",
      }),
      // Proyecto cerrado -> ignorado
      riesgoBase({
        idRiesgo: 204,
        codigoRiesgo: "R004",
        fechaCierreProyecto: "2026-12-01",
        fechaJustificacionRetiro: "2026-12-15",
        fechaRechazoRetiro: "2026-12-18",
      }),
    ];

    const res = construirBandejaTecnico({ ediciones, riesgos, hoyIso: HOY });
    expect(res.perfil).toBe("tecnico");
    expect(res.categorias.map((c) => c.clave)).toEqual([
      "EDICIONESAPUNTODECADUCARSINPROPUESTA",
      "EDICIONESPROPUESTASRECHAZADAS",
      "RIESGOSACEPTADOSRECHAZADOS",
      "RIESGOSRETIRADOSRECHAZADOS",
    ]);

    const [cat1, cat2, cat3, cat4] = res.categorias;
    expect(cat1?.elementos.map((e) => e.idEdicion)).toEqual([11, 12, 13]);
    expect(cat1?.elementos[0]?.rutaDestino).toBe("/gestiones/1/arbol?edicionId=11");
    expect(cat1?.elementos[0]?.diasHastaLimite).toBe(-1);

    expect(cat2?.elementos.map((e) => e.idEdicion)).toEqual([16]);
    expect(cat2?.elementos[0]?.rutaDestino).toBe("/gestiones/1/arbol?edicionId=16");
    expect(cat2?.elementos[0]?.detalle).toBe("Falta evidencia de suministrador");

    expect(cat3?.elementos.map((e) => e.idRiesgo)).toEqual([201]);
    expect(cat3?.elementos[0]?.rutaDestino).toBe("/gestiones/1/riesgos/201");

    expect(cat4?.elementos.map((e) => e.idRiesgo)).toEqual([203]);
    expect(cat4?.elementos[0]?.rutaDestino).toBe("/gestiones/1/riesgos/203");

    expect(res.total).toBe(6);
    // Urgentes: 2 vencidas (día -1 y día 0) + 1 rechazada + 1 aceptado rechazado + 1 retirado rechazado = 5
    expect(res.urgentes).toBe(5);
    expect(resumirTareas(res)).toEqual({ total: 6, urgentes: 5 });
  });
});

describe("bandeja de Calidad / Administrador (7 categorías rc1)", () => {
  it("deduplica categoría 1 de EDICIONESCADUCADAS y EDICIONESAPUNTODECADUCAR y respeta límites 0, 1, 15, 16", () => {
    const ediciones: FilaEdicionTarea[] = [
      // Preparada para publicar Y fecha proyecto caducada (-2) -> SOLO en cat 1 (deduplicada de cat 2)
      edicionBase({
        idEdicion: 31,
        edicion: 1,
        fechaPreparadaParaPublicar: "2026-12-26",
        usuarioProponePublicar: "Persona Prueba01",
        fechaMaxProximaPublicacionProyecto: "2026-12-27",
      }),
      // Preparada para publicar Y fecha proyecto a +5 días -> SOLO en cat 1 (deduplicada de cat 3)
      edicionBase({
        idEdicion: 32,
        edicion: 2,
        fechaPreparadaParaPublicar: "2026-12-26",
        fechaMaxProximaPublicacionProyecto: "2027-01-03",
      }),
      // Caducada (-1) sin preparar -> cat 2
      edicionBase({
        idEdicion: 33,
        edicion: 3,
        fechaMaxProximaPublicacionProyecto: "2026-12-28",
      }),
      // Día 0 -> NI en cat 2 (< hoy) NI en cat 3 (hoy+1..hoy+15)
      edicionBase({
        idEdicion: 34,
        edicion: 4,
        fechaMaxProximaPublicacionProyecto: "2026-12-29",
      }),
      // Día 1 -> cat 3
      edicionBase({
        idEdicion: 35,
        edicion: 5,
        fechaMaxProximaPublicacionProyecto: "2026-12-30",
      }),
      // Día 15 -> cat 3
      edicionBase({
        idEdicion: 36,
        edicion: 6,
        fechaMaxProximaPublicacionProyecto: "2027-01-13",
      }),
      // Día 16 -> fuera de cat 3
      edicionBase({
        idEdicion: 37,
        edicion: 7,
        fechaMaxProximaPublicacionProyecto: "2027-01-14",
      }),
      // Propuesta rechazada por Calidad -> fuera de cat 1, 2 y 3
      edicionBase({
        idEdicion: 38,
        edicion: 8,
        fechaMaxProximaPublicacionProyecto: "2026-12-20",
        propuestaRechazadaFecha: "2026-12-21",
      }),
    ];

    const res = construirBandejaCalidad({
      perfil: "calidad",
      alcance: "mias",
      ediciones,
      riesgos: [],
      materializaciones: [],
      hoyIso: HOY,
    });

    expect(res.categorias.map((c) => c.clave)).toEqual([
      "EDICIONESPREPARADASPARAPUBLICAR",
      "EDICIONESCADUCADAS",
      "EDICIONESAPUNTODECADUCAR",
      "RIESGOSPENDIENTESRETIPIFICAR",
      "RIESGOSACEPTADOSPORVISAR",
      "RIESGOSRETIRADOSPORVISAR",
      "RIESGOSMATERIALIZADOSPORDECIDIR",
    ]);

    expect(res.categorias[0]?.elementos.map((e) => e.idEdicion)).toEqual([31, 32]);
    expect(res.categorias[1]?.elementos.map((e) => e.idEdicion)).toEqual([33]);
    expect(res.categorias[2]?.elementos.map((e) => e.idEdicion)).toEqual([35, 36]);
    expect(res.total).toBe(5);
    expect(res.urgentes).toBe(1);
  });

  it("incluye R-PR-30 incluso en proyecto cerrado, y clasifica aceptados, retirados y materializaciones por decidir", () => {
    const riesgos: FilaRiesgoTarea[] = [
      // R-PR-30 en proyecto CERRADO con edición sin publicar -> DEBE entrar en cat 4
      riesgoBase({
        idProyecto: 9,
        proyecto: "EXP-PRUEBA-09",
        idRiesgo: 401,
        codigoRiesgo: "R009",
        fechaCierreProyecto: "2026-11-01",
        fechaPublicacion: null,
        codRiesgoBiblioteca: "R-PR-30",
      }),
      // R-PR-30 en edición YA publicada -> NO entra
      riesgoBase({
        idRiesgo: 402,
        codigoRiesgo: "R010",
        fechaPublicacion: "2026-12-01",
        codRiesgoBiblioteca: "R-PR-30",
      }),
      // Cat 5: aceptado por visar
      riesgoBase({
        idRiesgo: 403,
        codigoRiesgo: "R011",
        mitigacion: "Aceptar",
        fechaJustificacionAceptacion: "2026-12-22",
      }),
      // Ya visado -> NO entra en cat 5
      riesgoBase({
        idRiesgo: 404,
        codigoRiesgo: "R012",
        mitigacion: "Aceptar",
        fechaJustificacionAceptacion: "2026-12-22",
        fechaAprobacionAceptacion: "2026-12-24",
      }),
      // Cat 6: retirado por visar
      riesgoBase({
        idRiesgo: 405,
        codigoRiesgo: "R013",
        fechaJustificacionRetiro: "2026-12-23",
      }),
      // Ya rechazado -> NO entra en cat 6
      riesgoBase({
        idRiesgo: 406,
        codigoRiesgo: "R014",
        fechaJustificacionRetiro: "2026-12-23",
        fechaRechazoRetiro: "2026-12-24",
      }),
    ];

    const materializaciones: FilaMaterializacionTarea[] = [
      // Cat 7 (id 502 antes de 501 en entrada, debe quedar ordenado por id ascendente)
      materializacionBase({ idMaterializacion: 502, idRiesgo: 410, codigoRiesgo: "R020" }),
      materializacionBase({ idMaterializacion: 501, idRiesgo: 409, codigoRiesgo: "R019" }),
      // Ya tiene idNc -> excluida
      materializacionBase({ idMaterializacion: 503, idNc: 42 }),
      // Ya tiene paraNc -> excluida
      materializacionBase({ idMaterializacion: 504, paraNc: "No" }),
      // Riesgo aceptado y aprobado -> excluida
      materializacionBase({ idMaterializacion: 505, fechaAprobacionAceptacion: "2026-12-20" }),
      // Riesgo retirado -> excluida
      materializacionBase({ idMaterializacion: 506, fechaRetirado: "2026-12-20" }),
      // Proyecto cerrado -> excluida
      materializacionBase({ idMaterializacion: 507, fechaCierreProyecto: "2026-12-01" }),
    ];

    const res = construirBandejaCalidad({
      perfil: "administrador",
      alcance: "todas",
      ediciones: [],
      riesgos,
      materializaciones,
      hoyIso: HOY,
      explicaciones: {
        RIESGOSPENDIENTESRETIPIFICAR: "Explicación desde tabla de configuración.",
      },
    });

    expect(res.perfil).toBe("administrador");
    expect(res.alcance).toBe("todas");
    expect(res.categorias[3]?.elementos.map((e) => e.idRiesgo)).toEqual([401]);
    expect(res.categorias[3]?.explicacion).toBe("Explicación desde tabla de configuración.");
    expect(res.categorias[4]?.elementos.map((e) => e.idRiesgo)).toEqual([403]);
    expect(res.categorias[5]?.elementos.map((e) => e.idRiesgo)).toEqual([405]);
    expect(res.categorias[6]?.elementos.map((e) => e.idMaterializacion)).toEqual([501, 502]);
    expect(res.categorias[6]?.elementos[0]?.rutaDestino).toBe("/gestiones/1/riesgos/409");
    expect(res.total).toBe(5);
  });
});
