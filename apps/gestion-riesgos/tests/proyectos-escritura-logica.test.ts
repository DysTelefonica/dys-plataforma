import { describe, expect, it } from "vitest";
import {
  calcularCodigoDocumento,
  calcularCodigoProyecto,
  calcularFechaMaxPrimeraEdicion,
  calcularNombreParaNodo,
  calcularNombreProyecto,
  detectarEnUte,
  escribirFechaFirma,
  esRiesgoBibliotecaParaRetipificar,
  leerFechaFirma,
  mismoTextoNormalizado,
  siguienteCodigoRiesgo,
  siguienteCodigoRiesgoOferta,
  validarDatosGestion,
  validarRiesgoOferta,
} from "../src/server/proyectos-escritura-logica.js";

describe("detectarEnUte", () => {
  it("devuelve false con una sola jurídica, sea interna o externa", () => {
    expect(detectarEnUte("TSOL")).toBe(false);
    expect(detectarEnUte("Empresa Externa")).toBe(false);
    expect(detectarEnUte("")).toBe(false);
  });

  it("con varias jurídicas, solo es UTE si alguna no es TDE, TSOL ni TME", () => {
    expect(detectarEnUte("tsol|TME|TDE")).toBe(false);
    expect(detectarEnUte("TSOL|Empresa Externa")).toBe(true);
  });
});

describe("datos derivados del expediente", () => {
  it("compone el código de documento solo cuando el expediente tiene la forma número/año", () => {
    expect(calcularCodigoDocumento("4943/25")).toBe("IS254943CCCENN");
    expect(calcularCodigoDocumento("EXP-PRUEBA-02")).toBe("");
    expect(calcularCodigoDocumento(null)).toBe("");
  });

  it("toma el código de expediente, el de actividad o el largo, en ese orden", () => {
    const exp = { codexp: "4943/25", codigoactividad: "ACT-01", codexplargo: "LARGO-01" };
    expect(calcularCodigoProyecto(exp)).toBe("4943/25");
    expect(calcularCodigoProyecto({ ...exp, codexp: null })).toBe("ACT-01");
    expect(calcularCodigoProyecto({ ...exp, codexp: null, codigoactividad: " " })).toBe("LARGO-01");
    expect(calcularCodigoProyecto({ codexp: null, codigoactividad: null, codexplargo: null })).toBe(
      "",
    );
  });
});

describe("fecha de firma del contrato", () => {
  it("se escribe como dd/mm/aaaa y queda vacía si el expediente no la tiene", () => {
    expect(escribirFechaFirma(new Date(2026, 6, 5))).toBe("05/07/2026");
    expect(escribirFechaFirma(null)).toBeNull();
  });

  it.each([
    ["05/07/2026", "2026-07-05"],
    ["2026-07-05", "2026-07-05"],
    ["31/02/2026", null],
    ["12/31/2026", null],
    ["5/7/26", null],
    ["pendiente", null],
    ["", null],
    [null, null],
  ])("«%s» se lee como %s", (guardada, leida) => {
    expect(leerFechaFirma(guardada)).toBe(leida);
  });
});

describe("cálculo de fechas y nombres de proyecto", () => {
  it("calcula fecha máxima de primera edición como max(registro + 7d, hoy + 7d)", () => {
    expect(calcularFechaMaxPrimeraEdicion("2026-12-20", "2026-12-29")).toBe("2027-01-05");
    expect(calcularFechaMaxPrimeraEdicion("2027-01-02", "2026-12-29")).toBe("2027-01-09");
    expect(calcularFechaMaxPrimeraEdicion("2026-12-29", "2026-12-29")).toBe("2027-01-05");
  });

  it("nombra el proyecto con el nemotécnico o el título y el ordinal del expediente", () => {
    const exp = { nemotecnico: "PRUEBA", titulo: "Título de prueba", ordinal: null };
    expect(calcularNombreProyecto(exp)).toBe("PRUEBA");
    expect(calcularNombreProyecto({ ...exp, ordinal: "1" })).toBe("PRUEBA");
    expect(calcularNombreProyecto({ ...exp, ordinal: "8" })).toBe("PRUEBA (GR08)");
    expect(calcularNombreProyecto({ ...exp, ordinal: "Lote 8" })).toBe("PRUEBA");
    expect(calcularNombreProyecto({ ...exp, nemotecnico: null, ordinal: "12" })).toBe(
      "Título de prueba (GR12)",
    );
  });

  it("calcula nombreParaNodo según paraInformeAvisos y ordinal", () => {
    expect(calcularNombreParaNodo("Proyecto Prueba", "Sí", 1)).toBe("Proyecto Prueba");
    expect(calcularNombreParaNodo("Proyecto Prueba", "No", 1)).toBe("Proyecto Prueba (01)");
    expect(calcularNombreParaNodo("Proyecto Prueba (GR02)", "No", 2)).toBe(
      "Proyecto Prueba (GR02) (02)",
    );
  });
});

describe("generación de códigos secuenciales y retipificación", () => {
  it("genera siguienteCodigoRiesgoOferta (Re001, Re002, ...)", () => {
    expect(siguienteCodigoRiesgoOferta([])).toBe("Re001");
    expect(siguienteCodigoRiesgoOferta(["Re001", "Re004", "OF-09"])).toBe("Re005");
    expect(siguienteCodigoRiesgoOferta(["re009"])).toBe("Re010");
  });

  it("genera siguienteCodigoRiesgo (R001, R002, ...)", () => {
    expect(siguienteCodigoRiesgo([])).toBe("R001");
    expect(siguienteCodigoRiesgo(["R001", "R003"])).toBe("R004");
  });

  it("identifica riesgos tipo de biblioteca marcados para retipificar", () => {
    expect(esRiesgoBibliotecaParaRetipificar({ codigo: "RiesgoParaRetipificar" })).toBe(true);
    expect(esRiesgoBibliotecaParaRetipificar({ tipo: "Pendiente de retipificar" })).toBe(true);
    expect(esRiesgoBibliotecaParaRetipificar({ codigo: "BIB-001", tipo: "Técnico" })).toBe(false);
  });

  it("compara textos normalizados sin acentos ni mayúsculas", () => {
    expect(mismoTextoNormalizado("Desviación crítica", "  desviacion critica ")).toBe(true);
    expect(mismoTextoNormalizado("", "")).toBe(false);
  });
});

describe("validarDatosGestion", () => {
  const base = {
    proyecto: "EXP-PRUEBA-02",
    juridica: "TSOL",
    nombreProyecto: "Proyecto Prueba Dos",
    codigoDocumento: "GR-EXP-PRUEBA-02",
    nombreUsuarioCalidad: "Persona Prueba03",
    elaborado: "Persona Prueba01",
    revisado: "Persona Prueba03",
    aprobado: "Persona Prueba04",
    paraInformeAvisos: "Sí",
    enUte: "No",
    tieneResponsablesAutorizados: true,
    existeOtroProyectoEnExpediente: false,
  };

  it("acepta datos válidos", () => {
    expect(validarDatosGestion(base)).toEqual({
      ok: true,
      errores: [],
      conflictoDuplicado: false,
    });
  });

  it("rechaza Elaborado igual a Revisado sin distinguir mayúsculas ni espacios", () => {
    const res = validarDatosGestion({
      ...base,
      elaborado: "Persona Prueba01",
      revisado: "  persona prueba01 ",
    });
    expect(res.ok).toBe(false);
    expect(res.errores).toContain("La persona que elabora no puede ser la misma que revisa.");
  });

  it("rechaza expediente sin responsables autorizados", () => {
    const res = validarDatosGestion({ ...base, tieneResponsablesAutorizados: false });
    expect(res.ok).toBe(false);
    expect(res.errores).toContain("El expediente no tiene responsables autorizados registrados.");
  });

  it("rechaza duplicado cuando paraInformeAvisos es Sí y lo admite cuando es No", () => {
    const duplicado = validarDatosGestion({
      ...base,
      paraInformeAvisos: "Sí",
      existeOtroProyectoEnExpediente: true,
    });
    expect(duplicado.ok).toBe(false);
    expect(duplicado.conflictoDuplicado).toBe(true);

    const adicional = validarDatosGestion({
      ...base,
      paraInformeAvisos: "No",
      existeOtroProyectoEnExpediente: true,
    });
    expect(adicional.ok).toBe(true);
  });

  it("exige campos obligatorios y valores Sí/No válidos", () => {
    const res = validarDatosGestion({
      ...base,
      proyecto: "",
      juridica: " ",
      paraInformeAvisos: "TalVez",
      enUte: "Otro",
    });
    expect(res.ok).toBe(false);
    expect(res.errores.length).toBeGreaterThanOrEqual(4);
  });
});

describe("validarRiesgoOferta", () => {
  const base = {
    esEdicionUnoActiva: true,
    descripcion: "Desviación de plazos en suministro de equipos.",
    causaRaiz: "Dependencia de fabricante externo.",
    fechaDetectado: "2026-12-20",
    hoyIso: "2026-12-29",
    trasladar: "Sí",
    motivoNoIntegrado: null,
    requiereRiesgoDeBiblioteca: true,
    codRiesgoBiblioteca: "BIB-001",
    esRiesgoBibliotecaParaRetipificar: false,
    existeDuplicadoEnOferta: false,
    existeDuplicadoEnRiesgosEdicion: false,
  };

  it("acepta un riesgo de oferta válido en edición 1 activa", () => {
    expect(validarRiesgoOferta(base)).toEqual({
      ok: true,
      errores: [],
      conflictoDuplicado: false,
    });
  });

  it("rechaza si la edición activa no es edición 1 sin publicar", () => {
    const res = validarRiesgoOferta({ ...base, esEdicionUnoActiva: false });
    expect(res.ok).toBe(false);
    expect(res.errores[0]).toContain("edición 1 sin publicar");
  });

  it("rechaza fecha futura y falta de motivo cuando trasladar es No", () => {
    const res = validarRiesgoOferta({
      ...base,
      fechaDetectado: "2027-01-10",
      trasladar: "No",
      motivoNoIntegrado: " ",
    });
    expect(res.ok).toBe(false);
    expect(res.errores).toContain(
      "La fecha de detección no puede ser posterior a la fecha actual.",
    );
    expect(res.errores).toContain(
      "Debe indicar el motivo de no integración cuando el riesgo no se traslada.",
    );
  });

  it("rechaza riesgo de biblioteca marcado para retipificar y falta de biblioteca/causa raíz", () => {
    const retip = validarRiesgoOferta({ ...base, esRiesgoBibliotecaParaRetipificar: true });
    expect(retip.ok).toBe(false);
    expect(retip.errores).toContain(
      "Un riesgo de oferta no puede usar un riesgo tipo marcado para retipificar.",
    );

    const faltan = validarRiesgoOferta({
      ...base,
      codRiesgoBiblioteca: "",
      causaRaiz: "",
    });
    expect(faltan.ok).toBe(false);
    expect(faltan.errores).toContain("Debe seleccionar un riesgo de la biblioteca.");
    expect(faltan.errores).toContain("La causa raíz es obligatoria.");
  });

  it("detecta duplicados en oferta y en riesgos de la edición cuando trasladar es Sí", () => {
    const dupOferta = validarRiesgoOferta({ ...base, existeDuplicadoEnOferta: true });
    expect(dupOferta.ok).toBe(false);
    expect(dupOferta.conflictoDuplicado).toBe(true);

    const dupRiesgos = validarRiesgoOferta({ ...base, existeDuplicadoEnRiesgosEdicion: true });
    expect(dupRiesgos.ok).toBe(false);
    expect(dupRiesgos.conflictoDuplicado).toBe(true);

    const noTrasladado = validarRiesgoOferta({
      ...base,
      trasladar: "No",
      motivoNoIntegrado: "Asumido en oferta.",
      existeDuplicadoEnRiesgosEdicion: true,
    });
    expect(noTrasladado.ok).toBe(true);
  });
});
