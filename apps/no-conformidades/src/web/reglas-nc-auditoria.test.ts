import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type EdicionNcAuditoria,
  MENSAJES_NC_AUDITORIA,
  type OpcionesAltaNcAuditoria,
  type ValoresNcAuditoria,
} from "../shared/escritura-nc-auditoria";
import {
  avisoCierre,
  avisoNumero,
  comprobarAltaNc,
  comprobarEdicionNc,
  elegirAccion,
  esPuntoNuevo,
  fusionarNc,
  hayCambiosNc,
  listasNc,
  loCreado,
  loGrabado,
  partirNc,
  valoresInicialesNc,
} from "./reglas-nc-auditoria";

const OPCIONES: OpcionesAltaNcAuditoria = {
  tipos: [
    { valor: "NC", nombre: "No conformidad" },
    { valor: "OB", nombre: "Observación" },
    { valor: "OP", nombre: "Oportunidad de mejora" },
  ],
  puntosNorma: ["4.4.1 [8.1]", "5.3.2 [7.1.5]"],
  responsables: [{ id: 3, valor: "Persona Prueba03", nombre: "Persona Prueba03" }],
};
const BASE: ValoresNcAuditoria = {
  tipo: "NC",
  requiereAccion: "Sí",
  motivoNoAccion: "",
  descripcion: "Registro sin firmar.",
  causa: "Nadie\r\nlo revisa.",
  puntoNorma: "5.3.2 [7.1.5]",
  responsable: "Persona Prueba03",
  requiereControlEficacia: "Sí",
  motivoNoRequiereControlEficacia: "",
  fechaPrevistaControlEficacia: "2027-04-30",
  controlEficacia: "Revisar diez.",
  fechaApertura: "2026-11-20",
};
const SIN_ACCION: ValoresNcAuditoria = {
  ...BASE,
  requiereAccion: "No",
  motivoNoAccion: "Se firmó.",
  requiereControlEficacia: "No",
  motivoNoRequiereControlEficacia: "Se comprobó.",
  fechaPrevistaControlEficacia: "",
  controlEficacia: "",
};

describe("lo que falta", () => {
  afterEach(() => vi.useRealTimers());

  it("empieza vacía, con la apertura de hoy y la auditoría de la que se viene", () => {
    vi.useFakeTimers({ now: new Date("2026-12-26T23:30:00Z") });
    const { auditoria, fechaApertura, ...resto } = valoresInicialesNc("2");
    expect([auditoria, fechaApertura]).toEqual(["2", "2026-12-27"]);
    expect(new Set(Object.values(resto))).toEqual(new Set([""]));
  });

  it("se dice todo a la vez, con los mensajes del servidor", () => {
    const { alta, errores } = comprobarAltaNc({ ...valoresInicialesNc(""), fechaApertura: "" });
    expect(alta).toBeUndefined();
    const { tipo, descripcion, causa, puntoNorma, responsable, ...M } = MENSAJES_NC_AUDITORIA;
    expect(errores).toEqual({
      auditoria: "Elija la auditoría",
      ...{ tipo, descripcion, causa, puntoNorma, responsable },
      fechaApertura: M.fechaApertura,
      requiereAccion: M.requiereAccion,
      requiereControlEficacia: M.requiereControlEficacia,
    });
  });

  it("con «No» hacen falta los dos motivos; sin acciones no puede haber control", () => {
    const no = { ...SIN_ACCION, auditoria: "2", motivoNoAccion: " " };
    expect(comprobarAltaNc({ ...no, motivoNoRequiereControlEficacia: "" }).errores).toEqual({
      motivoNoAccion: MENSAJES_NC_AUDITORIA.motivoNoAccion,
      motivoNoRequiereControlEficacia: MENSAJES_NC_AUDITORIA.motivoNoRequiereControlEficacia,
    });
    const mal = { ...SIN_ACCION, auditoria: "2", requiereControlEficacia: "Sí" };
    expect(comprobarAltaNc(mal).errores).toEqual({
      requiereControlEficacia:
        "Si no requiere acciones correctivas no puede requerir control de eficacia",
    });
  });

  it("un punto o un responsable escrito a mano no pasa de 255 caracteres", () => {
    const largo = "a".repeat(256);
    const v = { ...BASE, auditoria: "2", puntoNorma: largo, responsable: largo };
    expect(comprobarAltaNc(v).errores).toEqual({
      puntoNorma: "No puede pasar de 255 caracteres",
      responsable: "No puede pasar de 255 caracteres",
    });
  });

  it("lo que ya no se ve no se envía", () => {
    const { alta } = comprobarAltaNc({
      ...BASE,
      ...SIN_ACCION,
      auditoria: "2",
      controlEficacia: "X",
    });
    expect(alta).toMatchObject({ controlEficacia: "", motivoNoAccion: "Se firmó." });
    expect(alta).not.toHaveProperty("auditoria");
    const con = comprobarAltaNc({ ...BASE, auditoria: "2", motivoNoAccion: "Ya no" });
    expect(con.alta).toMatchObject({ motivoNoAccion: "" });
  });
});

describe("lo que se elige", () => {
  it("sin acciones, tampoco hay control; al volver, el que se había dicho", () => {
    expect(elegirAccion("No", "Sí")).toEqual({
      requiereAccion: "No",
      requiereControlEficacia: "No",
    });
    expect(elegirAccion("Sí", "Sí")).toEqual({
      requiereAccion: "Sí",
      requiereControlEficacia: "Sí",
    });
  });

  it("cambiar el tipo avisa de que cambia el número", () => {
    expect(avisoNumero("NC", "OB", "3")).toBe(
      "Al grabar cambia su número: deja de ser la 3 y toma el siguiente de las observaciones.",
    );
    expect(avisoNumero("NC", "OP", "3")).toContain("de las oportunidades de mejora.");
    expect(avisoNumero("OB", "NC", "1")).toContain("de las no conformidades.");
    expect(avisoNumero("NC", "NC", "3")).toBeUndefined();
    expect(avisoNumero("NC", "", "3")).toBeUndefined();
  });

  it("decir que no requiere acciones avisa de que se cierra y de que las suyas se conservan", () => {
    const cierra = "Al grabar quedará cerrada en su fecha de apertura.";
    expect(avisoCierre("", "No", 0)).toBe(cierra);
    expect(avisoCierre("Sí", "No", 1)).toBe(`${cierra} La acción que ya tiene se conserva.`);
    expect(avisoCierre("Sí", "No", 2)).toBe(`${cierra} Las 2 acciones que ya tiene se conservan.`);
    expect(avisoCierre("No", "No", 2)).toBeUndefined();
    expect(avisoCierre("Sí", "Sí", 2)).toBeUndefined();
  });

  it("lo guardado que ya no se ofrece se puede dejar", () => {
    const antigua = { ...BASE, tipo: "XX", puntoNorma: "9.9", responsable: "Persona Prueba09" };
    const con = listasNc(OPCIONES, antigua);
    expect(con.tipo[0]).toEqual({ valor: "XX", texto: "XX (valor actual)" });
    expect(con.puntoNorma[0]?.texto).toBe("9.9 (valor actual)");
    expect(con.responsable[0]?.texto).toBe("Persona Prueba09 (valor actual)");
    expect(listasNc(OPCIONES, BASE)).toEqual(listasNc(OPCIONES));
  });

  it("un punto es nuevo si no está, aunque cambien las mayúsculas o los espacios", () => {
    expect(esPuntoNuevo("5.3.2  [7.1.5] ", OPCIONES.puntosNorma)).toBe(false);
    expect(esPuntoNuevo("Anexo A", ["anexo a"])).toBe(false);
    expect(esPuntoNuevo("6.1", OPCIONES.puntosNorma)).toBe(true);
  });
});

describe("la edición", () => {
  const de = (base: ValoresNcAuditoria) => partirNc(base);

  it("sin tocar nada no hay cambios; los saltos de línea del navegador no cuentan", () => {
    expect(hayCambiosNc(de(BASE).puesto, BASE)).toBe(false);
    expect(hayCambiosNc({ ...BASE, causa: " Nadie\nlo revisa. " }, BASE)).toBe(false);
    expect(hayCambiosNc({ ...BASE, tipo: "OB" }, BASE)).toBe(true);
  });

  it("lo que no se ha tocado va como llegó, y el plan que se deja de ver sale vacío", () => {
    const { cambio } = comprobarEdicionNc({ ...BASE, tipo: "OB" }, BASE);
    expect(cambio).toEqual({ base: BASE, valores: { ...BASE, tipo: "OB" } });
    const no = {
      ...BASE,
      requiereControlEficacia: "No",
      motivoNoRequiereControlEficacia: "Motivo",
    };
    expect(comprobarEdicionNc(no, BASE).cambio?.valores).toMatchObject({
      fechaPrevistaControlEficacia: "",
      controlEficacia: "",
    });
  });

  it("un tipo antiguo vale si no se cambia, y vacío no", () => {
    const rara = { ...BASE, tipo: "XX" };
    expect(comprobarEdicionNc({ ...rara, causa: "Otra" }, rara).errores).toEqual({});
    const sin = { ...BASE, tipo: "" };
    expect(comprobarEdicionNc({ ...sin, causa: "Otra" }, sin).errores).toEqual({
      tipo: MENSAJES_NC_AUDITORIA.tipo,
    });
  });

  it("una antigua sin acciones y con control se abre con «No» al control", () => {
    const rara = { ...SIN_ACCION, requiereControlEficacia: "Sí" };
    expect(de(rara).puesto.requiereControlEficacia).toBe("No");
    expect(de(rara).base).toBe(rara);
  });

  it("trae lo de otra persona y conserva lo propio", () => {
    const ahora = { ...BASE, descripcion: "Suya", puntoNorma: "4.4.1 [8.1]" };
    const { valores, traidos, choques } = fusionarNc(
      de(BASE),
      { ...BASE, descripcion: "Mía" },
      de(ahora),
    );
    expect(valores).toEqual({ ...BASE, descripcion: "Mía", puntoNorma: "4.4.1 [8.1]" });
    expect([traidos, choques]).toEqual([["puntoNorma"], ["descripcion"]]);
  });

  it("si se ha escrito el plan y la otra persona dice que no requiere acciones, sigue a la vista", () => {
    const { valores, choques } = fusionarNc(
      de(BASE),
      { ...BASE, controlEficacia: "Mi plan" },
      de(SIN_ACCION),
    );
    expect(valores).toMatchObject({
      requiereAccion: "Sí",
      requiereControlEficacia: "Sí",
      controlEficacia: "Mi plan",
    });
    expect(choques).toContain("requiereAccion");
    expect(comprobarEdicionNc(valores, SIN_ACCION).errores).toEqual({});
  });
});

describe("lo que se dice al grabar", () => {
  const edicion: EdicionNcAuditoria = { auditoria: "2026_Externa", numero: "3", valores: BASE };

  it("al crearla, qué es, de qué auditoría y lo que ha cambiado además", () => {
    expect(loCreado({ id: 9, numero: "4", tipo: "NC" }, "2026_Externa", BASE, false)).toEqual({
      hecho: "Creada: no conformidad 4 de 2026_Externa",
      ademas: undefined,
    });
    const nueva = loCreado(
      { id: 9, numero: "1", tipo: "OP" },
      "2026_Externa",
      { ...SIN_ACCION, puntoNorma: "6.1" },
      true,
    );
    expect(nueva.hecho).toBe("Creada: oportunidad de mejora 1 de 2026_Externa");
    expect(nueva.ademas).toBe(
      "Queda cerrada en su fecha de apertura. «6.1» se ha añadido a la lista de puntos de la norma.",
    );
  });

  it("al editarla, el número que tenía y si se cierra o se reabre", () => {
    const guardada = {
      id: 5,
      numero: "3",
      tipo: "NC",
      estadoAntes: "ENEJECUCION",
      estado: "ENEJECUCION",
    };
    expect(loGrabado(guardada, edicion, BASE, false)).toEqual({
      hecho: "Grabada: no conformidad 3 de 2026_Externa",
      ademas: undefined,
    });
    const otra = { ...guardada, numero: "2", tipo: "OB", estado: "Cerrada" };
    expect(loGrabado(otra, edicion, { ...SIN_ACCION, tipo: "OB" }, false)).toEqual({
      hecho: "Grabada: observación 2 de 2026_Externa",
      ademas: "Antes era la 3. Queda cerrada en su fecha de apertura.",
    });
    const reabierta = { ...guardada, estadoAntes: "Cerrada" };
    expect(loGrabado(reabierta, edicion, BASE, false).ademas).toBe("Ha dejado de estar cerrada.");
    const alCerrar = { ...guardada, estadoAntes: "CERRADAPTECE", estado: "Cerrada" };
    expect(loGrabado(alCerrar, edicion, BASE, false).ademas).toBe("Pasa a estar cerrada.");
  });
});
