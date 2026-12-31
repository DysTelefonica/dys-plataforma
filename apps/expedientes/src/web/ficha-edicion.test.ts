import { describe, expect, it } from "vitest";
import { CUERPO_VACIO } from "../shared/alta";
import type { Campo, Ficha } from "../shared/ficha";
import { type DatosEdicion, registrarSchema } from "../shared/registrar";
import {
  alAltaGeneral,
  CAMPOS_HOY,
  cabeceraDe,
  camposGeneralVista,
  cuerpoDe,
  estadoVista,
  finGarantiaVista,
  formularioDe,
  formularioDeCuerpo,
  hoyLocal,
  hpsAplicaVista,
  nemotecnicoDe,
  ORDINALES,
  opcionesAmbito,
  parseImporte,
  ponerHoy,
  reglasOrdinal,
  textoImporte,
  tipoVista,
} from "./ficha-edicion";

const campo = (clave: string, valor: string | number | null): Campo => ({
  clave,
  etiqueta: clave,
  tipo: "texto",
  valor,
});

/** La ficha de un expediente individual con todos los campos de General y Fechas. */
function ficha(general: Record<string, string | number | null> = {}): Ficha {
  const g: Record<string, string | number | null> = {
    ambito: "DEFENSA",
    hpsaplica: "No",
    codexp: "EXP/1",
    codexplargo: "LARGO/1",
    importelicitacion: 1000.5,
    importecontratacion: 900,
    titulo: "Un título",
    objetocontrato: "Objeto",
    nemotecnico: "NEM-1",
    cods4h: "S4H",
    npedido: "PED",
    codproyecto: "PROY",
    codigoactividad: "ACT",
    accesosharepoint: null,
    observaciones: "Obs",
    aplicatareas4h: "No",
    ...general,
  };
  return {
    general: Object.entries(g).map(([k, v]) => campo(k, v)),
    fechas: [
      campo("fechainiciolicitacion", "2026-01-10"),
      campo("fechapreoferta", null),
      campo("fechaoferta", "2026-02-01"),
      campo("fechadesestimada", null),
      campo("fechaperdida", null),
      campo("fechainiciocontrato", "2026-04-01"),
      campo("fechafincontrato", "2027-06-30"),
      campo("fechaadjudicacion", "2026-03-01"),
      campo("fechafirmacontrato", "2026-03-15"),
      campo("fechacertificacion", null),
    ],
    edicion: {
      idgradoclasificacion: 1,
      idorganocontratacion: 2,
      idejercito: 3,
      idoficinaprograma: 4,
      agedysaplica: "Sí",
      agedysgenerico: "No",
      postagedo: null,
      aplicaestado: "Sí",
      garantiameses: "12",
      ordinal: null,
    },
  } as unknown as Ficha;
}

const individual: DatosEdicion = {
  grados: [],
  organos: [],
  ejercitos: [
    { id: 3, nombre: "Tierra" },
    { id: 4, nombre: "N/A" },
  ],
  oficinas: [],
  calidad: [],
  seguridad: [{ id: 7, nombre: "Persona 1" }],
  banderas: { esam: "No", eslote: "No", esbasado: "No", esexpediente: "Sí" },
  padre: null,
  enlazadoE2E: false,
  ordinalE2E: null,
};
const loteDeAm: DatosEdicion = {
  ...individual,
  banderas: { esam: "No", eslote: "Sí", esbasado: "No", esexpediente: "No" },
  padre: { esam: "Sí", eslote: "No", nemotecnico: "AM-1" },
};
const basadoDeAm: DatosEdicion = {
  ...individual,
  banderas: { esam: "No", eslote: "No", esbasado: "Sí", esexpediente: "No" },
  padre: { esam: "Sí", eslote: "No", nemotecnico: "AM-1" },
};
const acuerdoMarco: DatosEdicion = {
  ...individual,
  banderas: { esam: "Sí", eslote: "No", esbasado: "No", esexpediente: "No" },
};

describe("formularioDe: lo guardado, como lo muestra el legacy", () => {
  it("convierte cada campo a texto, con vacío para lo que no tiene valor", () => {
    expect(formularioDe(ficha())).toEqual({
      ambito: "DEFENSA",
      aplicaestado: "Sí",
      agedys: "normal",
      hpsaplica: "No",
      codexp: "EXP/1",
      codexplargo: "LARGO/1",
      importelicitacion: "1.000,5",
      importecontratacion: "900",
      titulo: "Un título",
      objetocontrato: "Objeto",
      idgradoclasificacion: "1",
      nemotecnico: "NEM-1",
      ordinal: "",
      idorganocontratacion: "2",
      idejercito: "3",
      idoficinaprograma: "4",
      cods4h: "S4H",
      npedido: "PED",
      codproyecto: "PROY",
      codigoactividad: "ACT",
      accesosharepoint: "",
      observaciones: "Obs",
      postagedo: "Sí",
      aplicatareas4h: "No",
      fechainiciolicitacion: "2026-01-10",
      fechapreoferta: "",
      fechaoferta: "2026-02-01",
      fechadesestimada: "",
      fechaperdida: "",
      fechainiciocontrato: "2026-04-01",
      fechafincontrato: "2027-06-30",
      garantiameses: "12",
      fechaadjudicacion: "2026-03-01",
      fechafirmacontrato: "2026-03-15",
      fechacertificacion: "",
    });
  });
});

describe("cuerpoDe: el cuerpo del PUT", () => {
  const base = () => formularioDe(ficha());

  it("convierte los ids y los importes y deja el resto como está", () => {
    const r = cuerpoDe(base());
    expect(r).toMatchObject({
      cuerpo: {
        agedys: "normal",
        importelicitacion: 1000.5,
        importecontratacion: 900,
        idgradoclasificacion: 1,
        idejercito: 3,
        ambito: "DEFENSA",
        titulo: "Un título",
        postagedo: "Sí",
      },
    });
  });

  it("no lleva responsables de calidad ni de seguridad, y el servidor rechaza un cuerpo que los lleve", () => {
    const r = cuerpoDe(base());
    if ("error" in r) throw new Error(r.error);
    expect(registrarSchema.safeParse(r.cuerpo).success).toBe(true);
    for (const campo of ["idresponsablecalidad", "idresponsableseguridad"]) {
      expect(r.cuerpo).not.toHaveProperty(campo);
      expect(registrarSchema.safeParse({ ...r.cuerpo, [campo]: 7 }).success, campo).toBe(false);
    }
  });

  it("un id vacío es null y AGEDYS sin elegir es null", () => {
    const r = cuerpoDe({ ...base(), idejercito: "", agedys: "", importelicitacion: "" });
    expect(r).toMatchObject({
      cuerpo: { idejercito: null, agedys: null, importelicitacion: null },
    });
  });

  it("rechaza un importe que no es un número, con el campo en el mensaje", () => {
    expect(cuerpoDe({ ...base(), importelicitacion: "mucho" })).toEqual({
      error:
        "El importe de licitación no es válido. Use el punto solo para los millares y la coma para los decimales, como en 1.234,56.",
    });
    expect(cuerpoDe({ ...base(), importecontratacion: "1e" })).toEqual({
      error:
        "El importe de contratación no es válido. Use el punto solo para los millares y la coma para los decimales, como en 1.234,56.",
    });
  });

  it("una opción de AGEDYS desconocida no se envía", () => {
    expect(cuerpoDe({ ...base(), agedys: "quizá" })).toEqual({
      error: "La opción de AGEDYS no es válida.",
    });
  });
});

describe("parseImporte", () => {
  it.each([
    ["", null],
    ["  ", null],
    ["1000", 1000],
    ["1000,5", 1000.5],
    ["1.234", 1234],
    ["1.234.567", 1234567],
    ["1.234,56", 1234.56],
    ["-3", -3],
    ["+1.234,5", 1234.5],
    [",5", 0.5],
    ["1234,", 1234],
  ])("«%s» → %s", (texto, esperado) => {
    expect(parseImporte(texto)).toBe(esperado);
  });

  it.each(["abc", "1,2,3", "12 €", "1e5", "--1", ",", "1 234"])("«%s» no es un número", (texto) => {
    expect(parseImporte(texto)).toBeUndefined();
  });

  it.each([
    "12.34",
    "1.2345",
    "1234.56",
    "1234.567",
    "1000.5",
    ".5",
    "1.",
    "1..234",
    "1.23,4",
    "1,234.5",
    "1,234,567",
  ])("«%s» tiene un punto o una coma mal puestos y no se interpreta", (texto) => {
    expect(parseImporte(texto)).toBeUndefined();
  });
});

describe("textoImporte: el importe guardado, como se escribe", () => {
  it.each([
    [null, ""],
    [0, "0"],
    [900, "900"],
    [1234, "1.234"],
    [1234.56, "1.234,56"],
    [-1234567.891, "-1.234.567,891"],
    [0.0000001, "0,0000001"],
    [1e15, "1.000.000.000.000.000"],
  ])("%s → «%s»", (importe, esperado) => {
    expect(textoImporte(importe)).toBe(esperado);
  });

  it.each([
    0,
    1,
    999,
    1000,
    1234,
    1234.5,
    1234.56,
    0.1,
    0.1 + 0.2,
    1000.005,
    1234.56789,
    1 / 3,
    98765432.123456,
    999999999999.99,
    123456789012345.67,
    1e15,
  ])("abrir y guardar %s sin tocarlo no cambia el importe, tampoco en negativo", (importe) => {
    const importes = { importelicitacion: importe, importecontratacion: importe && -importe };
    expect(cuerpoDe(formularioDe(ficha(importes)))).toMatchObject({ cuerpo: importes });
    expect(cuerpoDe(formularioDeCuerpo({ ...CUERPO_VACIO, ...importes }))).toMatchObject({
      cuerpo: importes,
    });
  });
});

describe("formularioDe: el N.º de lote guardado (Form_FormExpedienteGeneral.cls:341-344)", () => {
  /** El ordinal que muestra el formulario de una ficha cuyo ordinal guardado es `guardado`. */
  const ordinalMostrado = (guardado: string | null) => {
    const f = ficha();
    (f.edicion as unknown as { ordinal: string | null }).ordinal = guardado;
    return formularioDe(f).ordinal;
  };

  it.each([
    ["01", "01"],
    ["3", "3"],
    ["100", "100"],
    [null, ""],
  ])("el ordinal numérico «%s» se muestra tal cual", (guardado, esperado) => {
    expect(ordinalMostrado(guardado)).toBe(esperado);
  });

  it.each(["x", "1a", "bis"])(
    "el ordinal no numérico «%s» no se muestra: el combo queda vacío y al guardar se escribe NULL",
    (guardado) => {
      expect(ordinalMostrado(guardado)).toBe("");
    },
  );
});

describe("camposGeneralVista: el N.º de lote en la lectura (EstablecerDatos, :329-355)", () => {
  const general = (tipo: string) => [
    campo("titulo", "Un título"),
    { ...campo("ordinal", "03"), etiqueta: "N.º de lote" },
    campo("tipo", tipo),
  ];
  const etiquetas = (tipo: string) => camposGeneralVista(general(tipo)).map((c) => c.etiqueta);

  it("un lote lo llama «N.º de lote»", () => {
    expect(etiquetas("Lote")).toEqual(["titulo", "N.º de lote", "tipo"]);
  });

  it.each(["Contrato Basado de AM", "Contrato Basado de Lote"])(
    "un basado lo llama «N.º de basado» (%s)",
    (tipo) => {
      expect(etiquetas(tipo)).toEqual(["titulo", "N.º de basado", "tipo"]);
      expect(camposGeneralVista(general(tipo))[1]?.valor).toBe("03");
    },
  );

  it.each(["Acuerdo Marco", "Expediente individual"])(
    "un %s no tiene número: el legacy oculta el rótulo y el control",
    (tipo) => {
      expect(etiquetas(tipo)).toEqual(["titulo", "tipo"]);
    },
  );

  it("sin tipo calculado se deja como estaba", () => {
    expect(etiquetas("")).toEqual(["titulo", "N.º de lote", "tipo"]);
  });
});

describe("combos y botones", () => {
  it("Ordinal ofrece 01 a 20", () => {
    expect(ORDINALES).toHaveLength(20);
    expect(ORDINALES[0]).toBe("01");
    expect(ORDINALES[19]).toBe("20");
  });

  it("los ámbitos son Defensa, Fuera y HPS, y se conserva el guardado aunque cambie la caja", () => {
    expect(opcionesAmbito("")).toEqual(["DEFENSA", "FUERA", "HPS"]);
    expect(opcionesAmbito("Defensa")).toEqual(["Defensa", "FUERA", "HPS"]);
    expect(opcionesAmbito("OTRO")).toEqual(["DEFENSA", "FUERA", "HPS", "OTRO"]);
  });

  it("«Aplica HPS» muestra lo que se va a guardar: Sí en el ámbito HPS y, si no, lo guardado o No", () => {
    const f = formularioDe(ficha());
    expect(hpsAplicaVista({ ...f, ambito: "HPS" })).toBe("Sí");
    expect(hpsAplicaVista({ ...f, ambito: "hps" })).toBe("Sí");
    expect(hpsAplicaVista({ ...f, ambito: "FUERA" })).toBe("No");
    expect(hpsAplicaVista({ ...f, ambito: "FUERA", hpsaplica: "Sí" })).toBe("Sí");
    expect(hpsAplicaVista({ ...f, ambito: "FUERA", hpsaplica: "" })).toBe("No");
  });

  it("«Hoy» escribe la fecha de hoy en el campo pedido y en ningún otro", () => {
    const f = formularioDe(ficha());
    expect(CAMPOS_HOY).toHaveLength(8);
    for (const c of CAMPOS_HOY) {
      const nuevo = ponerHoy(f, c, "2026-12-16");
      expect(nuevo[c]).toBe("2026-12-16");
      expect({ ...nuevo, [c]: f[c] }).toEqual(f);
    }
  });

  it("hoyLocal da el día natural del navegador con dos cifras", () => {
    expect(hoyLocal(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe("ordinal y nemotécnico según el tipo (EstablecerDatos)", () => {
  it("un acuerdo marco y un expediente individual no tienen ordinal ni botón", () => {
    for (const d of [acuerdoMarco, individual]) {
      expect(reglasOrdinal(d)).toEqual({ visible: false, etiqueta: "", botonNemotecnico: false });
    }
  });

  it("un lote: «N.º de lote» y botón; un basado: «N.º de basado» y botón", () => {
    expect(reglasOrdinal(loteDeAm)).toEqual({
      visible: true,
      etiqueta: "N.º de lote",
      botonNemotecnico: true,
    });
    expect(reglasOrdinal(basadoDeAm)).toEqual({
      visible: true,
      etiqueta: "N.º de basado",
      botonNemotecnico: true,
    });
  });

  it("sin tipo que se pueda calcular, el ordinal se ve y el botón no", () => {
    const sinTipo = { ...individual, banderas: { ...individual.banderas, esexpediente: "No" } };
    expect(reglasOrdinal(sinTipo)).toMatchObject({ visible: true, botonNemotecnico: false });
  });

  it("el texto de Tipo sale de las banderas y del padre", () => {
    expect(tipoVista(individual)).toBe("Expediente individual");
    expect(tipoVista(acuerdoMarco)).toBe("Acuerdo Marco");
    expect(tipoVista(loteDeAm)).toBe("Lote");
    expect(tipoVista(basadoDeAm)).toBe("Contrato Basado de AM");
  });

  it("el botón Nemotécnico usa el padre, el ordinal y el ejército elegidos", () => {
    const f = { ...formularioDe(ficha()), ordinal: "3", idejercito: "3" };
    expect(nemotecnicoDe(f, basadoDeAm, individual.ejercitos)).toBe("AM-1_CB03_Tierra");
    expect(nemotecnicoDe({ ...f, idejercito: "4" }, basadoDeAm, individual.ejercitos)).toBe(
      "AM-1_CB03",
    );
    expect(nemotecnicoDe(f, loteDeAm, individual.ejercitos)).toBe("AM-1_L03");
    expect(nemotecnicoDe({ ...f, ordinal: "" }, loteDeAm, individual.ejercitos)).toBe("");
  });

  it("sin padre, el botón deja el nemotécnico que hay", () => {
    expect(nemotecnicoDe(formularioDe(ficha()), individual, [])).toBe("NEM-1");
  });
});

describe("estado y fin de garantía vivos (pestaña Fechas)", () => {
  const f0 = () => formularioDe(ficha());

  it("la cabecera del formulario lleva las banderas guardadas y las fechas del formulario", () => {
    expect(cabeceraDe(f0(), individual, "2028-06-30")).toMatchObject({
      esexpediente: "Sí",
      fechafincontrato: "2027-06-30",
      garantiameses: "12",
      fechafingarantia: "2028-06-30",
    });
  });

  it("el fin de garantía solo cambia si cambia el fin de contrato, los meses o la recepción", () => {
    const inicial = f0();
    expect(finGarantiaVista(inicial, f0(), individual, "2020-01-01")).toBe("2020-01-01");
    expect(
      finGarantiaVista(inicial, { ...f0(), garantiameses: "6" }, individual, "2020-01-01"),
    ).toBe("2027-12-30");
    expect(
      finGarantiaVista(
        inicial,
        { ...f0(), fechacertificacion: "2027-01-31", garantiameses: "1" },
        individual,
        "",
      ),
    ).toBe("2027-02-28");
  });

  it("el estado es el título mejorado en mayúsculas y se recalcula con lo escrito", () => {
    const inicial = f0();
    const fin = "2028-06-30";
    expect(estadoVista(inicial, inicial, individual, "2026-12-16", fin)).toEqual({
      texto: "EN FASE DE EJECUCIÓN",
    });
    expect(
      estadoVista(
        inicial,
        { ...inicial, fechaperdida: "2026-12-01" },
        individual,
        "2026-12-16",
        fin,
      ),
    ).toEqual({ texto: "PERDIDO" });
    expect(
      estadoVista(inicial, { ...inicial, aplicaestado: "No" }, individual, "2026-12-16", fin),
    ).toEqual({ texto: "NOAPLICA" });
  });

  describe("con el contrato terminado", () => {
    const terminado = {
      ...f0(),
      fechainiciocontrato: "2026-01-01",
      fechafincontrato: "2026-06-30",
      fechaadjudicacion: "2026-01-01",
      fechafirmacontrato: "2026-01-02",
    };

    it("sin fin de garantía guardado y sin tocar sus datos, da el motivo del legacy", () => {
      expect(estadoVista(terminado, terminado, individual, "2026-12-16", "")).toEqual({
        error: "El método GetESTADOCalculado ha devuelto el p_Error: \nNo coinciden los tipos",
      });
    });

    it("si se cambian los meses, el fin de garantía se recalcula y el estado se puede calcular", () => {
      expect(
        estadoVista(terminado, { ...terminado, garantiameses: "6" }, individual, "2026-12-16", ""),
      ).toEqual({ texto: "EN GARANTÍA" });
      expect(
        estadoVista(terminado, { ...terminado, garantiameses: "3" }, individual, "2026-12-16", ""),
      ).toEqual({ texto: "CERRADO" });
    });
  });
});

describe("formularioDeCuerpo (alta)", () => {
  it("la cabecera vacía del alta da un formulario de texto con POSTAGEDO «Sí» y vuelve igual", () => {
    const f = formularioDeCuerpo(CUERPO_VACIO);
    expect(f.postagedo).toBe("Sí");
    expect(f.agedys).toBe("");
    expect(f.idorganocontratacion).toBe("");
    expect(cuerpoDe(f)).toEqual({ cuerpo: CUERPO_VACIO });
  });

  it("los valores heredados del padre pasan a texto y vuelven con su tipo", () => {
    const heredado = {
      ...CUERPO_VACIO,
      agedys: "normal" as const,
      idorganocontratacion: 12,
      importelicitacion: 1000.5,
      ordinal: "03",
    };
    const f = formularioDeCuerpo(heredado);
    expect(f).toMatchObject({
      agedys: "normal",
      idorganocontratacion: "12",
      importelicitacion: "1.000,5",
      importecontratacion: "",
      ordinal: "03",
    });
    expect(cuerpoDe(f)).toEqual({ cuerpo: heredado });
  });
});

describe("alAltaGeneral: el alta rápida de General añade la opción al combo y la elige", () => {
  const datos: DatosEdicion = {
    ...individual,
    grados: [{ id: 1, nombre: "Secreto" }],
    organos: [{ id: 5, nombre: "Junta" }],
    oficinas: [{ id: 6, nombre: "Oficina B" }],
  };
  const form = { ...formularioDe(ficha()), titulo: "Sin registrar" };

  it("cada combo de General tiene su catálogo y su campo, y elige solo ese campo", () => {
    const casos = [
      ["grados", "grados", "idgradoclasificacion"],
      ["organos", "organos", "idorganocontratacion"],
      ["ejercitos", "ejercitos", "idejercito"],
      ["oficinas", "oficinas", "idoficinaprograma"],
    ] as const;
    for (const [clave, lista, campo] of casos) {
      const tras = alAltaGeneral(datos, form, clave, { id: 77, nombre: "Nueva" });
      expect(tras.datos[lista].some((o) => o.id === 77 && o.nombre === "Nueva")).toBe(true);
      expect(tras.form[campo]).toBe("77");
      // El resto del formulario (incluido lo escrito sin registrar) y de los combos queda igual.
      expect({ ...tras.form, [campo]: form[campo] }).toEqual(form);
      for (const otra of ["grados", "organos", "ejercitos", "oficinas"] as const) {
        if (otra !== lista) expect(tras.datos[otra]).toBe(datos[otra]);
      }
    }
  });

  it("deja la opción en su sitio por nombre sin distinguir mayúsculas y no toca los datos de entrada", () => {
    const antes = structuredClone(datos);
    const tras = alAltaGeneral(datos, form, "ejercitos", { id: 9, nombre: "aire" });
    expect(tras.datos.ejercitos.map((o) => o.nombre)).toEqual(["aire", "N/A", "Tierra"]);
    expect(datos).toEqual(antes);
  });

  it("límites: combo vacío, nombre repetido con otro id (empate por id) y mismo id ya presente", () => {
    const vacio = alAltaGeneral({ ...datos, organos: [] }, form, "organos", {
      id: 3,
      nombre: "Único",
    });
    expect(vacio.datos.organos).toEqual([{ id: 3, nombre: "Único" }]);
    const empate = alAltaGeneral(datos, form, "oficinas", { id: 4, nombre: "Oficina B" });
    expect(empate.datos.oficinas.map((o) => o.id)).toEqual([4, 6]);
    // El servidor ya la había devuelto: no se duplica.
    const yaEsta = alAltaGeneral(datos, form, "organos", { id: 5, nombre: "Junta" });
    expect(yaEsta.datos.organos).toEqual([{ id: 5, nombre: "Junta" }]);
    expect(yaEsta.form.idorganocontratacion).toBe("5");
  });
});
