import { describe, expect, it } from "vitest";
import { ESTADOS_TITULO } from "./estados.js";
import {
  AM_GUARDADO_CON_PADRE,
  type CabeceraExpediente,
  type ContextoMotivoNoOK,
  ESTADOS,
  estadoCalculado,
  estadoIdentificador,
  estadoTexto,
  estadoTitulo,
  fechaFinGarantia,
  fechasIrregulares,
  finGarantiaDelFormulario,
  motivoNoOK,
  nemotecnicoCalculado,
  normalizarCabecera,
  ordinalCalculado,
  ordinalPropuestoDerivado,
  tipoCalculado,
  tipoCalculadoTexto,
  tipoInformeCalculado,
  tituloPropuestoDerivado,
} from "./expediente-dominio.js";

const HOY = "2026-06-15";

/** Un contrato con todos los datos y vigente a HOY (fin de contrato: 2026-12-31). */
const contrato: CabeceraExpediente = {
  aplicaestado: "Sí",
  fechaadjudicacion: "2025-01-10",
  fechainiciocontrato: "2025-02-01",
  fechafincontrato: "2026-12-31",
  garantiameses: "12",
  fechafirmacontrato: "2025-01-20",
  fechafingarantia: "2027-12-31",
};

describe("estadoCalculado (GetESTADOCalculado)", () => {
  it("«No» en APLICAESTADO es NoAPlica aunque las fechas sean irregulares", () => {
    const c = { aplicaestado: "No", fechainiciocontrato: "2025-02-01" };
    expect(estadoCalculado(c, HOY)).toBe("NoAPlica");
  });

  it("un APLICAESTADO que no es Sí ni No sigue con las fechas", () => {
    expect(estadoCalculado({ aplicaestado: "" }, HOY)).toBe("Oferta");
    expect(estadoCalculado({ aplicaestado: null, fechainiciocontrato: "2025-02-01" }, HOY)).toBe(
      "Desconocido",
    );
  });

  it("compara «Sí» sin distinguir mayúsculas (Option Compare Database)", () => {
    expect(estadoCalculado({ ...contrato, aplicaestado: "sí" }, HOY)).toBe("EnEjecucion");
    expect(estadoCalculado({ aplicaestado: "NO" }, HOY)).toBe("NoAPlica");
  });

  it("con fechas irregulares es Desconocido", () => {
    const c = { aplicaestado: "Sí", fechainiciocontrato: "2025-02-01" };
    expect(estadoCalculado(c, HOY)).toBe("Desconocido");
  });

  it("la desestimación gana a la pérdida y a todo lo demás", () => {
    const c = { ...contrato, fechadesestimada: "2025-03-01", fechaperdida: "2025-04-01" };
    expect(estadoCalculado(c, HOY)).toBe("Desestimado");
  });

  it("la pérdida es Perdido", () => {
    expect(estadoCalculado({ ...contrato, fechaperdida: "2025-04-01" }, HOY)).toBe("Perdido");
  });

  it.each([
    ["con oferta", { fechaoferta: "2026-01-01" }, "Oferta"],
    [
      "con oferta y preoferta",
      { fechaoferta: "2026-01-01", fechapreoferta: "2025-12-01" },
      "Oferta",
    ],
    ["solo con preoferta", { fechapreoferta: "2025-12-01" }, "Preoferta"],
    ["sin ninguna de las dos", {}, "Oferta"],
  ] as const)("sin adjudicación, %s es %s", (_caso, fechas, esperado) => {
    expect(estadoCalculado({ aplicaestado: "Sí", ...fechas }, HOY)).toBe(esperado);
  });

  it("adjudicada sin fin de contrato es Adjudicada", () => {
    expect(estadoCalculado({ aplicaestado: "Sí", fechaadjudicacion: "2026-01-01" }, HOY)).toBe(
      "Adjudicada",
    );
  });

  it("hasta el día del fin de contrato (incluido) está en ejecución", () => {
    expect(estadoCalculado({ ...contrato, fechafincontrato: HOY }, HOY)).toBe("EnEjecucion");
  });

  it("la recepción sustituye al fin de contrato como fecha final", () => {
    const c = {
      ...contrato,
      fechafincontrato: "2026-06-01",
      fechacertificacion: "2026-07-01",
      fechafingarantia: "2027-07-01",
    };
    expect(estadoCalculado(c, HOY)).toBe("EnEjecucion");
  });

  it("pasada la fecha final, hasta el fin de garantía (incluido) está en garantía", () => {
    const c = { ...contrato, fechafincontrato: "2026-06-14", fechafingarantia: HOY };
    expect(estadoCalculado(c, HOY)).toBe("EnGarantia");
  });

  it("pasado el fin de garantía está cerrado", () => {
    const c = { ...contrato, fechafincontrato: "2026-06-14", fechafingarantia: "2026-06-14" };
    expect(estadoCalculado(c, HOY)).toBe("Cerrado");
  });

  it("pasada la fecha final sin fin de garantía falla como el CDate del legacy", () => {
    const c = { ...contrato, fechafincontrato: "2026-06-14", fechafingarantia: null };
    expect(() => estadoCalculado(c, HOY)).toThrow(
      "El método GetESTADOCalculado ha devuelto el p_Error: \nNo coinciden los tipos",
    );
  });
});

describe("textos del estado (Entorno.ColEstados*)", () => {
  it("ESTADOCalculadoTexto, ESTADOCalculadoTitulo y el identificador de cada estado", () => {
    const todos = [
      ["Preoferta", "PreOferta", "En fase de PreOferta", "PreOferta"],
      ["Oferta", "Oferta", "En fase de Oferta", "Oferta"],
      ["Adjudicada", "Adjudicada", "Adjudicada", "Adjudicada"],
      ["EnEjecucion", "Ejecución", "En fase de Ejecución", "EnEjecucion"],
      ["EnGarantia", "Garantía", "En Garantía", "EnGarantia"],
      ["Cerrado", "Cerrado", "Cerrado", "Cerrado"],
      ["Desestimado", "Desestimado", "Desestimado", "Desestimado"],
      ["Perdido", "Perdido", "Perdido", "Perdido"],
      ["NoAPlica", "NoAPlica", "NoAPlica", "NoAPlica"],
      ["Desconocido", "Desconocido", "Desconocido", "Desconocido"],
    ] as const;
    for (const [estado, texto, titulo, id] of todos) {
      expect([estadoTexto(estado), estadoTitulo(estado), estadoIdentificador(estado)]).toEqual([
        texto,
        titulo,
        id,
      ]);
    }
  });
});

describe("una sola fuente de los títulos del estado", () => {
  it("lo que escribe Registrar (ESTADOCalculadoTexto) son exactamente los títulos de estados.ts", () => {
    expect(ESTADOS.map((e) => estadoTexto(e))).toEqual([...ESTADOS_TITULO]);
  });
});

describe("fechasIrregulares (SonFechasIrregulares)", () => {
  it("un contrato completo no es irregular", () => {
    expect(fechasIrregulares({ ...contrato, fechacertificacion: "2026-12-31" })).toBeNull();
    expect(fechasIrregulares({})).toBeNull();
  });

  it("la desestimación y la pérdida cortan antes de cualquier comprobación", () => {
    const rota = { fechainiciocontrato: "2025-02-01" };
    expect(fechasIrregulares({ ...rota, fechadesestimada: "2025-03-01" })).toBeNull();
    expect(fechasIrregulares({ ...rota, fechaperdida: "2025-03-01" })).toBeNull();
  });

  it.each([
    [
      "inicio sin fin",
      { fechainiciocontrato: "2025-02-01", garantiameses: "12" },
      "Fecha inicio contrato rellena y no lo está Fecha Fin contrato",
    ],
    [
      "fin sin inicio",
      { fechafincontrato: "2026-12-31", garantiameses: "12" },
      "Fecha fin contrato rellena y no lo está Fecha inicio contrato",
    ],
    [
      "inicio sin meses de garantía",
      { fechainiciocontrato: "2025-02-01", fechafincontrato: "2026-12-31" },
      "Fecha inicio contrato rellena y no lo están los mneses de garantía",
    ],
    [
      "inicio con meses no numéricos",
      { fechainiciocontrato: "2025-02-01", fechafincontrato: "2026-12-31", garantiameses: "doce" },
      "Fecha inicio contrato rellena y no lo están los mneses de garantía",
    ],
    [
      "firma sin el resto",
      { fechafirmacontrato: "2025-01-20" },
      "Fecha firma del contrato rellena pero una de estas tres no están rellenas.FechaInicioContrato,FechaFinContrato o GARANTIAMESES ",
    ],
    [
      "recepción sin el resto",
      { fechacertificacion: "2026-12-31" },
      "Fecha certificación rellena pero una de estas 4 no están rellenas.FechaInicioContrato,FechaFinContrato,GARANTIAMESES o FECHAFIRMACONTRATO ",
    ],
    [
      "recepción sin firma",
      {
        fechacertificacion: "2026-12-31",
        fechainiciocontrato: "2025-02-01",
        fechafincontrato: "2026-12-31",
        garantiameses: "0",
      },
      "Fecha certificación rellena pero una de estas 4 no están rellenas.FechaInicioContrato,FechaFinContrato,GARANTIAMESES o FECHAFIRMACONTRATO ",
    ],
  ] as const)("%s: devuelve el motivo literal", (_caso, c, motivo) => {
    expect(fechasIrregulares(c)).toBe(motivo);
  });

  it("el motivo de inicio sin fin gana al de fin sin inicio y al de las demás", () => {
    expect(
      fechasIrregulares({ fechainiciocontrato: "2025-02-01", fechafirmacontrato: "2025-01-20" }),
    ).toBe("Fecha inicio contrato rellena y no lo está Fecha Fin contrato");
  });

  it("una fecha mal formada no cuenta como fecha (IsDate)", () => {
    expect(
      fechasIrregulares({ fechainiciocontrato: "2025-02-30", fechafincontrato: "" }),
    ).toBeNull();
  });
});

describe("fechaFinGarantia (Expediente.FechaFinGarantiaCalculada)", () => {
  it("suma los meses al fin de contrato", () => {
    expect(fechaFinGarantia({ fechafincontrato: "2026-03-15", garantiameses: "12" })).toBe(
      "2027-03-15",
    );
  });

  it("si hay recepción, suma los meses a la recepción", () => {
    const c = {
      fechafincontrato: "2026-03-15",
      fechacertificacion: "2026-05-20",
      garantiameses: 6,
    };
    expect(fechaFinGarantia(c)).toBe("2026-11-20");
  });

  it.each([
    ["2026-01-31", "1", "2026-02-28"],
    ["2028-01-31", "1", "2028-02-29"],
    ["2026-03-31", "-1", "2026-02-28"],
    ["2026-11-30", "3", "2027-02-28"],
    ["2026-05-31", "1", "2026-06-30"],
    ["2026-01-15", "0", "2026-01-15"],
  ])("DateAdd m: %s + %s meses = %s", (fin, meses, esperado) => {
    expect(fechaFinGarantia({ fechafincontrato: fin, garantiameses: meses })).toBe(esperado);
  });

  it("redondea los meses fraccionarios como VBA (al par en el .5)", () => {
    expect(fechaFinGarantia({ fechafincontrato: "2026-01-10", garantiameses: "2.5" })).toBe(
      "2026-03-10",
    );
    expect(fechaFinGarantia({ fechafincontrato: "2026-01-10", garantiameses: "3.5" })).toBe(
      "2026-05-10",
    );
  });

  it("sin fin de contrato o sin meses numéricos no hay fecha", () => {
    expect(fechaFinGarantia({ garantiameses: "12" })).toBeNull();
    expect(fechaFinGarantia({ fechafincontrato: "2026-03-15" })).toBeNull();
    expect(fechaFinGarantia({ fechafincontrato: "2026-03-15", garantiameses: "" })).toBeNull();
    expect(fechaFinGarantia({ fechafincontrato: "2026-03-15", garantiameses: "x" })).toBeNull();
    expect(fechaFinGarantia({ fechacertificacion: "2026-05-20", garantiameses: "6" })).toBeNull();
  });
});

describe("finGarantiaDelFormulario (BeforeUpdate de la pestaña Fechas)", () => {
  const guardada: CabeceraExpediente = {
    fechafincontrato: "2026-06-30",
    garantiameses: "12",
    fechacertificacion: null,
    fechafingarantia: "2020-01-01",
  };

  it("si no se toca ninguno de los tres campos, queda la fecha guardada, aunque no coincida con el cálculo", () => {
    expect(finGarantiaDelFormulario(guardada, { ...guardada, titulo: "otro" })).toBe("2020-01-01");
    expect(finGarantiaDelFormulario({ ...guardada, fechafingarantia: null }, guardada)).toBe("");
  });

  it("si cambia el fin de contrato, los meses o la recepción, se recalcula", () => {
    expect(finGarantiaDelFormulario(guardada, { ...guardada, garantiameses: "6" })).toBe(
      "2026-12-30",
    );
    expect(
      finGarantiaDelFormulario(guardada, { ...guardada, fechafincontrato: "2026-07-31" }),
    ).toBe("2027-07-31");
    expect(
      finGarantiaDelFormulario(guardada, {
        ...guardada,
        fechacertificacion: "2026-01-31",
        garantiameses: "1",
      }),
    ).toBe("2026-02-28");
  });

  it("al recalcular, vacío si faltan los meses o el fin de contrato", () => {
    expect(finGarantiaDelFormulario(guardada, { ...guardada, garantiameses: "" })).toBe("");
    expect(finGarantiaDelFormulario(guardada, { ...guardada, fechafincontrato: "" })).toBe("");
  });

  it("vacío y ausente son lo mismo: no cuenta como cambio", () => {
    expect(finGarantiaDelFormulario(guardada, { ...guardada, fechacertificacion: "" })).toBe(
      "2020-01-01",
    );
  });
});

describe("tipoCalculado, tipoCalculadoTexto y tipoInformeCalculado", () => {
  const si = (...claves: string[]) =>
    Object.fromEntries(
      ["esam", "eslote", "esexpediente", "esbasado"].map((k) => [
        k,
        claves.includes(k) ? "Sí" : "No",
      ]),
    ) as CabeceraExpediente;

  it("AM gana a todo, luego Lote, luego Expediente", () => {
    expect(tipoCalculado(si("esam", "eslote", "esexpediente", "esbasado"), null)).toBe(1);
    expect(tipoCalculado(si("eslote", "esexpediente", "esbasado"), null)).toBe(2);
    expect(tipoCalculado(si("esexpediente", "esbasado"), null)).toBe(5);
  });

  it("un basado es de AM o de Lote según su padre; sin padre o de otro tipo no tiene tipo", () => {
    expect(tipoCalculado(si("esbasado"), { esam: "Sí", eslote: "No" })).toBe(3);
    expect(tipoCalculado(si("esbasado"), { esam: "No", eslote: "Sí" })).toBe(4);
    expect(tipoCalculado(si("esbasado"), { esam: "Sí", eslote: "Sí" })).toBe(3);
    expect(tipoCalculado(si("esbasado"), { esam: "No", eslote: "No" })).toBeNull();
    expect(tipoCalculado(si("esbasado"), null)).toBeNull();
    expect(tipoCalculado(si(), null)).toBeNull();
  });

  it("el texto de cada tipo es el de Entorno.ColTiposExpedientes", () => {
    expect([1, 2, 3, 4, 5, null].map((t) => tipoCalculadoTexto(t as never))).toEqual([
      "Acuerdo Marco",
      "Lote",
      "Contrato Basado de AM",
      "Contrato Basado de Lote",
      "Expediente individual",
      null,
    ]);
  });

  it("TipoInforme: AM, Lote, Basado y C, con el basado antes que el expediente", () => {
    expect(tipoInformeCalculado(si("esam", "eslote"))).toBe("AM");
    expect(tipoInformeCalculado(si("eslote", "esbasado"))).toBe("Lote");
    expect(tipoInformeCalculado(si("esbasado", "esexpediente"))).toBe("Basado");
    expect(tipoInformeCalculado(si("esexpediente"))).toBe("C");
    expect(tipoInformeCalculado(si())).toBe("");
  });
});

describe("nemotecnicoCalculado (GetNemotecnicoCalculado)", () => {
  const padre = { nemotecnico: "AM_X", esam: "Sí", eslote: "No" };
  const basado = { esam: "No", eslote: "No", esexpediente: "No", esbasado: "Sí" };

  it("sin padre conserva el suyo", () => {
    expect(nemotecnicoCalculado({ nemotecnico: "PROPIO" }, { padre: null, ejercito: null })).toBe(
      "PROPIO",
    );
  });

  it("con padre sin nemotécnico queda vacío", () => {
    const ctx = { padre: { ...padre, nemotecnico: "" }, ejercito: null };
    expect(nemotecnicoCalculado({ ...basado, ordinal: "1" }, ctx)).toBe("");
  });

  it.each([
    ["con ordinal y ejército", "3", "ET", "AM_X_CB03_ET"],
    ["con ordinal y ejército N/A", "3", "N/A", "AM_X_CB03"],
    ["con ordinal y sin ejército", "3", null, "AM_X_CB03"],
    ["sin ordinal y con ejército", "", "ET", "AM_X_ET"],
    ["con ordinal no numérico y con ejército", "x", "ET", "AM_X_ET"],
    ["sin ordinal y ejército N/A", "", "N/A", ""],
    ["sin ordinal ni ejército", "", null, ""],
  ])("basado de AM %s", (_caso, ordinal, ejercito, esperado) => {
    expect(nemotecnicoCalculado({ ...basado, ordinal }, { padre, ejercito })).toBe(esperado);
  });

  it("un basado de lote se calcula igual", () => {
    const lote = { nemotecnico: "L_X", esam: "No", eslote: "Sí" };
    expect(
      nemotecnicoCalculado({ ...basado, ordinal: "12" }, { padre: lote, ejercito: "AR" }),
    ).toBe("L_X_CB12_AR");
  });

  it("un lote es padre_Lnn solo con ordinal numérico", () => {
    const lote = { esam: "No", eslote: "Sí", esexpediente: "No", esbasado: "No" };
    expect(nemotecnicoCalculado({ ...lote, ordinal: "2" }, { padre, ejercito: "ET" })).toBe(
      "AM_X_L02",
    );
    expect(nemotecnicoCalculado({ ...lote, ordinal: "" }, { padre, ejercito: null })).toBe("");
  });

  it("los demás tipos con padre quedan vacíos", () => {
    const individual = { esam: "No", eslote: "No", esexpediente: "Sí", esbasado: "No" };
    expect(
      nemotecnicoCalculado({ ...individual, nemotecnico: "X" }, { padre, ejercito: null }),
    ).toBe("");
  });
});

describe("ordinalCalculado (Expediente.OrdinalCalculado)", () => {
  it("sin padre no hay ordinal", () => {
    expect(ordinalCalculado(null)).toBe("");
  });

  it("el primer lote derivado es 01", () => {
    expect(ordinalCalculado([])).toBe("01");
  });

  it("el siguiente al último, con dos cifras", () => {
    expect(ordinalCalculado(["01", "03", "02"])).toBe("04");
    expect(ordinalCalculado(["09"])).toBe("10");
  });

  it("el último es el mayor como texto (ORDER BY Ordinal DESC)", () => {
    expect(ordinalCalculado(["99", "100"])).toBe("100");
    expect(ordinalCalculado(["9", "10"])).toBe("10");
  });

  it("si el último no es numérico no propone nada", () => {
    expect(ordinalCalculado(["01", "x"])).toBe("");
    expect(ordinalCalculado([null])).toBe("");
  });
});

describe("ordinalPropuestoDerivado (FormExpedienteAltaTipo:140-159)", () => {
  it("sin hermanos propone 01", () => {
    expect(ordinalPropuestoDerivado([])).toBe("01");
  });

  it("propone el siguiente al último con dos cifras", () => {
    expect(ordinalPropuestoDerivado(["01", "03", "02"])).toBe("04");
    expect(ordinalPropuestoDerivado(["09"])).toBe("10");
  });

  it("el último es el mayor como texto (ORDER BY Ordinal DESC)", () => {
    expect(ordinalPropuestoDerivado(["9", "10"])).toBe("10");
  });

  it("si el último no es numérico propone 01", () => {
    expect(ordinalPropuestoDerivado(["01", "x"])).toBe("01");
    expect(ordinalPropuestoDerivado([null])).toBe("01");
  });

  it("borde 99 → 100 (Format no recorta) y un hueco no se rellena", () => {
    expect(ordinalPropuestoDerivado(["99"])).toBe("100");
    expect(ordinalPropuestoDerivado(["01", "05"])).toBe("06");
  });

  it("un hermano sin número (NULL) no es el último si hay otro con número", () => {
    expect(ordinalPropuestoDerivado([null, "03", ""])).toBe("04");
  });
});

describe("tituloPropuestoDerivado (modExpedienteDerivado:64-87)", () => {
  it("lote: L<n> del título del padre, sin ceros", () => {
    expect(tituloPropuestoDerivado({ eslote: "Sí", esbasado: "No", ordinal: "03" }, "Radios")).toBe(
      "L3 del Radios",
    );
  });

  it("basado: CB<n> del título del padre", () => {
    expect(tituloPropuestoDerivado({ eslote: "No", esbasado: "Sí", ordinal: "12" }, "Radios")).toBe(
      "CB12 del Radios",
    );
  });

  it("conserva el título si el ordinal no es numérico, no es derivado o el padre no tiene título", () => {
    const c = { titulo: "Propio", eslote: "Sí", esbasado: "No", ordinal: "x" };
    expect(tituloPropuestoDerivado(c, "Radios")).toBe("Propio");
    expect(tituloPropuestoDerivado({ ...c, ordinal: "01" }, "")).toBe("Propio");
    expect(tituloPropuestoDerivado({ ...c, ordinal: "01", eslote: "No" }, "Radios")).toBe("Propio");
  });
});

describe("normalizarCabecera (Registrar:73-77)", () => {
  it.each([
    [undefined, "Sí"],
    [null, "Sí"],
    ["", "Sí"],
    ["quizá", "Sí"],
    ["Sí", "Sí"],
    ["No", "No"],
    ["no", "no"],
  ])("POSTAGEDO %j queda %j", (entrada, esperado) => {
    expect(normalizarCabecera({ postagedo: entrada }).postagedo).toBe(esperado);
  });

  it("HPSAplica vacío es No, y el ámbito HPS lo fuerza a Sí", () => {
    expect(normalizarCabecera({ hpsaplica: "" }).hpsaplica).toBe("No");
    expect(normalizarCabecera({ hpsaplica: "No", ambito: "Defensa" }).hpsaplica).toBe("No");
    expect(normalizarCabecera({ hpsaplica: "No", ambito: "HPS" }).hpsaplica).toBe("Sí");
    expect(normalizarCabecera({ ambito: "HPS" }).hpsaplica).toBe("Sí");
  });

  it.each([
    ["1", "01"],
    ["07", "07"],
    ["12", "12"],
    ["123", "123"],
    ["2,5", "03"],
    ["", ""],
    ["abc", "abc"],
  ])("el ordinal %j queda %j (Format «00»)", (entrada, esperado) => {
    expect(normalizarCabecera({ ordinal: entrada }).ordinal).toBe(esperado);
  });

  it("el responsable de seguridad «0» queda vacío", () => {
    expect(normalizarCabecera({ idresponsableseguridad: "0" }).idresponsableseguridad).toBeNull();
    expect(normalizarCabecera({ idresponsableseguridad: 0 }).idresponsableseguridad).toBeNull();
    expect(normalizarCabecera({ idresponsableseguridad: 7 }).idresponsableseguridad).toBe(7);
  });

  it("no cambia el resto ni modifica el original", () => {
    const original = { titulo: "T", postagedo: "" };
    const nueva = normalizarCabecera(original);
    expect(nueva.titulo).toBe("T");
    expect(original.postagedo).toBe("");
  });
});

describe("motivoNoOK (MotivoNoOK:861-1100, cabecera)", () => {
  const valida: CabeceraExpediente = {
    titulo: "Título",
    esam: "No",
    eslote: "No",
    esexpediente: "Sí",
    esbasado: "No",
    aplicaestado: "No",
    tipo: "Expediente individual",
    codexp: "C-1",
    agedysaplica: "No",
    ambito: "Defensa",
  };
  const sinContexto: ContextoMotivoNoOK = {
    inicial: null,
    padre: null,
    tieneDpds: false,
    tienePecal: false,
    duplicados: {},
  };
  const motivo = (c: Partial<CabeceraExpediente>, ctx: Partial<ContextoMotivoNoOK> = {}) =>
    motivoNoOK({ ...valida, ...c }, { ...sinContexto, ...ctx });

  it("una cabecera válida no tiene motivo", () => {
    expect(motivoNoOK(valida, sinContexto)).toBeNull();
  });

  it.each([
    [{ titulo: "" }, "El título del expediente es obligatorio"],
    [{ titulo: null }, "El título del expediente es obligatorio"],
    [{ esam: "" }, "No se ha rellenado EsAM"],
    [{ eslote: null }, "No se ha rellenado EsLote"],
    [{ esexpediente: "?" }, "No se ha rellenado EsExpediente"],
    [{ esbasado: "" }, "No se ha rellenado EsBasado"],
    [{ aplicaestado: "" }, "APLICAESTADO se ha de rellenar"],
  ])("obligatorios %j: «%s»", (c, esperado) => {
    expect(motivo(c)).toBe(esperado);
  });

  it("los obligatorios se comprueban en el orden del legacy", () => {
    expect(motivo({ titulo: "", esam: "", aplicaestado: "" })).toBe(
      "El título del expediente es obligatorio",
    );
    expect(motivo({ esam: "", eslote: "" })).toBe("No se ha rellenado EsAM");
  });

  it("con APLICAESTADO «Sí» devuelve el motivo de las fechas irregulares", () => {
    const c = { aplicaestado: "Sí", fechainiciocontrato: "2025-02-01" };
    expect(motivo(c)).toBe("Fecha inicio contrato rellena y no lo está Fecha Fin contrato");
  });

  it("con APLICAESTADO «No» no mira las fechas", () => {
    expect(motivo({ aplicaestado: "No", fechainiciocontrato: "2025-02-01" })).toBeNull();
  });

  it.each([
    [{ esam: "Sí", eslote: "Sí" }, "No puede ser Acuerdo Marco y Lote a la vez"],
    [
      { esam: "Sí", esexpediente: "Sí" },
      "No puede ser Acuerdo Marco y Expediente individual a la vez",
    ],
    [
      { esam: "Sí", esexpediente: "No", esbasado: "Sí" },
      "No puede ser Acuerdo Marco y Basado a la vez",
    ],
    [
      { esam: "Sí", esexpediente: "No", idexpedientepadre: 4 },
      "Un Acuerdo Marco no puede tener padre",
    ],
    [{ eslote: "Sí", esexpediente: "Sí" }, "No puede ser Lote y Expediente individual a la vez"],
    [{ eslote: "Sí", esexpediente: "No", esbasado: "Sí" }, "No puede ser Lote y Basado a la vez"],
    [{ esexpediente: "No" }, "Debe seleccionar un tipo (EsAM, EsLote, EsExpediente o EsBasado)"],
  ])("tipología %j: «%s»", (c, esperado) => {
    expect(motivo(c)).toBe(esperado);
  });

  it("un AM ya guardado con padre dice cómo quitárselo; en un alta, no", () => {
    const am = { esam: "Sí", esexpediente: "No", idexpedientepadre: 4 };
    expect(motivo(am, { inicial: { ...valida, ...am } })).toBe(AM_GUARDADO_CON_PADRE);
    expect(motivo(am, { inicial: null })).toBe("Un Acuerdo Marco no puede tener padre");
  });

  it("un AM sin padre y un Lote con padre son válidos", () => {
    expect(
      motivo({ esam: "Sí", esexpediente: "No", tipo: "Acuerdo Marco", idexpedientepadre: "" }),
    ).toBeNull();
    expect(
      motivo({ eslote: "Sí", esexpediente: "No", tipo: "Lote", idexpedientepadre: 4, codexp: "" }),
    ).toBeNull();
  });

  it("sin Tipo lo calcula; si no sale ninguno es obligatorio", () => {
    expect(motivo({ tipo: "" })).toBeNull();
    const basado = { tipo: "", esexpediente: "No", esbasado: "Sí" };
    expect(motivo(basado, { padre: { esam: "Sí", eslote: "No" } })).toBeNull();
    expect(motivo(basado, { padre: null })).toBe("El Tipo de expediente es obligatorio");
    expect(motivo(basado, { padre: { esam: "No", eslote: "No" } })).toBe(
      "El Tipo de expediente es obligatorio",
    );
  });

  it("el código es obligatorio salvo en los lotes", () => {
    expect(motivo({ codexp: "" })).toBe(
      "El código de Expediente es obligatorio (salvo para Lotes)",
    );
    expect(motivo({ codexp: null })).toBe(
      "El código de Expediente es obligatorio (salvo para Lotes)",
    );
  });

  it("el ordinal, si se rellena, ha de ser numérico", () => {
    expect(motivo({ ordinal: "uno" })).toBe("El ordinal ha de ser un valor numérico");
    expect(motivo({ ordinal: "01" })).toBeNull();
    expect(motivo({ ordinal: "" })).toBeNull();
  });

  it("AGEDYS: hay que indicar si aplica y, si aplica, si es genérico", () => {
    expect(motivo({ agedysaplica: "" })).toBe("Se ha de indicar si aplica a AGEDYS");
    expect(motivo({ agedysaplica: null })).toBe("Se ha de indicar si aplica a AGEDYS");
    expect(motivo({ agedysaplica: "Sí", agedysgenerico: "" })).toBe(
      "Si aplica Agedys, indicar si es genérico",
    );
    expect(motivo({ agedysaplica: "Sí", agedysgenerico: "No" })).toBeNull();
  });

  it("no se puede quitar AGEDYS si ya tiene DPDs vinculados", () => {
    const inicial = { ...valida, agedysaplica: "Sí" };
    expect(motivo({}, { inicial, tieneDpds: true })).toBe(
      "No se puede quitar AGEDYS: ya tiene DPDs vinculados.",
    );
    expect(motivo({}, { inicial, tieneDpds: false })).toBeNull();
    expect(motivo({}, { inicial: valida, tieneDpds: true })).toBeNull();
    expect(motivo({}, { inicial: null, tieneDpds: true })).toBeNull();
    expect(
      motivo({ agedysaplica: "Sí", agedysgenerico: "No" }, { inicial, tieneDpds: true }),
    ).toBeNull();
  });

  describe("duplicados", () => {
    const casos = [
      ["titulo", "Título", "El Título ya existe en el Expediente ID: 9"],
      ["codexp", "C-1", "El Código corto ya existe en el Expediente ID: 9"],
      ["codexplargo", "CL-1", "El Código Largo ya existe en el Expediente ID: 9"],
      ["npedido", "P-1", "El NPedido ya existe en el Expediente ID: 9"],
      ["nemotecnico", "NEMO", "El Nemotécnico ya existe en el Expediente ID: 9"],
      ["codproyecto", "PRY", "El Código de Proyecto ya existe en el Expediente ID: 9"],
    ] as const;

    it.each(casos)("en un alta, %s repetido", (campo, valor, esperado) => {
      expect(motivo({ [campo]: valor }, { duplicados: { [campo]: 9 } })).toBe(esperado);
    });

    it.each(casos)("al editar, %s solo se comprueba si cambia", (campo, valor, esperado) => {
      const duplicados = { [campo]: 9 };
      const igual = { ...valida, [campo]: valor };
      expect(motivo({ [campo]: valor }, { inicial: igual, duplicados })).toBeNull();
      const otro = { ...valida, [campo]: `${valor}-antes` };
      expect(motivo({ [campo]: valor }, { inicial: otro, duplicados })).toBe(esperado);
    });

    it("un cambio solo de mayúsculas no cuenta como cambio (Option Compare Database)", () => {
      const inicial = { ...valida, titulo: "TÍTULO" };
      expect(motivo({ titulo: "título" }, { inicial, duplicados: { titulo: 9 } })).toBeNull();
    });

    it("un valor vacío no se comprueba", () => {
      const duplicados = { codexplargo: 9, npedido: 9, nemotecnico: 9, codproyecto: 9 };
      expect(motivo({ codexplargo: "", npedido: null }, { duplicados })).toBeNull();
    });

    it("se comprueban en el orden título, código, código largo, pedido, nemotécnico y proyecto", () => {
      const todos = {
        titulo: 1,
        codexp: 2,
        codexplargo: 3,
        npedido: 4,
        nemotecnico: 5,
        codproyecto: 6,
      };
      const c = { codexplargo: "CL", npedido: "P", nemotecnico: "N", codproyecto: "PR" };
      expect(motivo(c, { duplicados: todos })).toBe("El Título ya existe en el Expediente ID: 1");
      expect(motivo(c, { duplicados: { ...todos, titulo: undefined } })).toBe(
        "El Código corto ya existe en el Expediente ID: 2",
      );
      expect(motivo(c, { duplicados: { codproyecto: 6, nemotecnico: 5 } })).toBe(
        "El Nemotécnico ya existe en el Expediente ID: 5",
      );
    });
  });

  it("el ámbito es obligatorio", () => {
    expect(motivo({ ambito: "" })).toBe("Se ha de indicar un ámbito (Defensa, Fuera o HPS)");
    expect(motivo({ ambito: null })).toBe("Se ha de indicar un ámbito (Defensa, Fuera o HPS)");
  });

  it("un duplicado se comunica antes que un ámbito vacío", () => {
    expect(motivo({ ambito: "" }, { duplicados: { titulo: 3 } })).toBe(
      "El Título ya existe en el Expediente ID: 3",
    );
  });

  it("adjudicado con PECAL requiere responsable de calidad", () => {
    const adjudicado = { fechaadjudicacion: "2026-01-01" };
    const esperado = "Expediente adjudicado con PECAL requiere un Responsable de Calidad";
    expect(motivo(adjudicado, { tienePecal: true })).toBe(esperado);
    expect(motivo({ ...adjudicado, idresponsablecalidad: "" }, { tienePecal: true })).toBe(
      esperado,
    );
    expect(motivo({ ...adjudicado, idresponsablecalidad: 5 }, { tienePecal: true })).toBeNull();
    expect(motivo(adjudicado, { tienePecal: false })).toBeNull();
    expect(motivo({}, { tienePecal: true })).toBeNull();
  });

  it("desestimado o perdido no cuenta como adjudicado", () => {
    const base = { fechaadjudicacion: "2026-01-01" };
    expect(motivo({ ...base, fechadesestimada: "2026-02-01" }, { tienePecal: true })).toBeNull();
    expect(motivo({ ...base, fechaperdida: "2026-02-01" }, { tienePecal: true })).toBeNull();
  });
});
