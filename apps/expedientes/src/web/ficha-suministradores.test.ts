import { describe, expect, it } from "vitest";
import type { NodoSuministrador } from "../shared/ficha";
import {
  buscarNodo,
  contarEmpresas,
  etiquetaUte,
  evaluarDestino,
  idsDelArbol,
  nombreUte,
  nombreVisible,
  padreDe,
  posicionesParaAnadir,
  posicionesParaMover,
  principales,
  puedeQuitar,
  rolDelNodo,
  textoCuenta,
} from "./ficha-suministradores";

const nodo = (
  id: number,
  nombre: string,
  extra: Partial<NodoSuministrador> = {},
): NodoSuministrador => ({
  id,
  suministradorId: id,
  nombre,
  nemotecnico: null,
  cif: `B${9001 + id}`,
  principal: true,
  empresaPropia: false,
  descripcion: null,
  socios: [],
  hijos: [],
  ...extra,
});

describe("nombreVisible", () => {
  it("prefiere el nemotécnico y, si falta o está en blanco, usa el nombre", () => {
    expect(nombreVisible(nodo(1, "Ingeniería Naval Atlántica, S.A.", { nemotecnico: "INA" }))).toBe(
      "INA",
    );
    expect(nombreVisible(nodo(1, "Ingeniería Naval Atlántica, S.A."))).toBe(
      "Ingeniería Naval Atlántica, S.A.",
    );
    expect(nombreVisible(nodo(1, "Ingeniería Naval Atlántica, S.A.", { nemotecnico: "  " }))).toBe(
      "Ingeniería Naval Atlántica, S.A.",
    );
  });
});

describe("rolDelNodo", () => {
  it("la raíz es contratista principal y los hijos, suministradores de su padre", () => {
    const hijo = nodo(2, "Mecanizados", { nemotecnico: "MPL", principal: false });
    const padre = nodo(1, "Ingeniería", { nemotecnico: "INA", hijos: [hijo] });
    expect(rolDelNodo(padre, null)).toBe("Contratista principal");
    expect(rolDelNodo(hijo, padre)).toBe("Suministrador de INA");
  });

  it("una raíz que no es contratista principal es una participación de Telefónica", () => {
    const hps = nodo(3, "Participada", { principal: false });
    expect(rolDelNodo(hps, null)).toBe("Participación Telefónica");
  });
});

describe("UTE", () => {
  const a = nodo(1, "Ingeniería Naval", { nemotecnico: "INA" });
  const b = nodo(2, "Comunicaciones del Duero", { nemotecnico: "CTD" });
  const c = nodo(3, "Cables Alcarreños");

  it("la etiqueta de cada principal nombra a los demás con su nombre visible", () => {
    expect(etiquetaUte(a, [a, b, c])).toBe("UTE con: CTD, Cables Alcarreños");
    expect(etiquetaUte(c, [a, b, c])).toBe("UTE con: INA, CTD");
  });

  it("un único principal no forma UTE", () => {
    expect(etiquetaUte(a, [a])).toBeNull();
    expect(nombreUte([a])).toBeNull();
  });

  it("una participación de Telefónica no cuenta para la UTE", () => {
    const hps = nodo(4, "Participada", { principal: false });
    expect(principales([a, hps, b])).toEqual([a, b]);
    expect(etiquetaUte(a, [a, hps])).toBeNull();
    expect(etiquetaUte(a, [a, hps, b])).toBe("UTE con: CTD");
    expect(etiquetaUte(hps, [a, hps, b])).toBeNull();
    expect(nombreUte([a, hps, b])).toBe("UTE · INA + CTD");
  });

  it("el grupo se nombra con todos los principales", () => {
    expect(nombreUte([a, b])).toBe("UTE · INA + CTD");
  });
});

describe("contarEmpresas", () => {
  it("cuenta todos los nodos del árbol y lo escribe en singular o plural", () => {
    const arbol = [
      nodo(1, "A", { hijos: [nodo(3, "C", { hijos: [nodo(4, "D")] })] }),
      nodo(2, "B"),
    ];
    expect(contarEmpresas(arbol)).toBe(4);
    expect(contarEmpresas([])).toBe(0);
    expect(textoCuenta(0)).toBe("0 empresas");
    expect(textoCuenta(1)).toBe("1 empresa");
    expect(textoCuenta(4)).toBe("4 empresas");
  });
});

describe("posiciones para añadir una empresa", () => {
  const hijo = nodo(3, "Mecanizados", { nemotecnico: "MPL", principal: false });
  const ina = nodo(1, "Ingeniería Naval", { nemotecnico: "INA", hijos: [hijo] });
  const ctd = nodo(2, "Comunicaciones del Duero", { nemotecnico: "CTD" });

  it("ofrece la raíz y cada nodo, con el rol en la etiqueta", () => {
    const posiciones = posicionesParaAnadir([ina], 9);
    expect(posiciones.map((p) => p.idpadre)).toEqual([null, 1, 3]);
    expect(posiciones.map((p) => p.etiqueta)).toEqual([
      "Colocar aquí como contratista principal",
      "Colocar aquí como suministrador de INA",
      "Colocar aquí como suministrador de MPL",
    ]);
    expect(posiciones.map((p) => p.rol)).toEqual([
      "contratista principal",
      "suministrador de INA",
      "suministrador de MPL",
    ]);
  });

  it("avisa de la UTE en la raíz cuando ya hay contratistas principales", () => {
    expect(posicionesParaAnadir([], 9)[0]?.aviso).toBeNull();
    expect(posicionesParaAnadir([ina], 9)[0]?.aviso).toBe("Formará una UTE con: INA");
    expect(posicionesParaAnadir([ina, ctd], 9)[0]?.aviso).toBe("Formará una UTE con: INA, CTD");
    expect(posicionesParaAnadir([ina], 9)[1]?.aviso).toBeNull();
  });

  it("una participación de Telefónica no cuenta para el aviso de UTE", () => {
    const hps = nodo(4, "Participada", { principal: false });
    expect(posicionesParaAnadir([hps], 9)[0]?.aviso).toBeNull();
  });

  it("no ofrece las posiciones donde la misma empresa ya está bajo ese padre", () => {
    // La empresa 3 ya cuelga de INA: puede ir en la raíz y bajo MPL, no bajo INA.
    expect(posicionesParaAnadir([ina], 3).map((p) => p.idpadre)).toEqual([null, 3]);
    // La empresa 1 ya es raíz: no se ofrece la raíz.
    expect(posicionesParaAnadir([ina], 1).map((p) => p.idpadre)).toEqual([1, 3]);
  });
});

describe("posiciones para mover una empresa", () => {
  const nieto = nodo(4, "Cables", { nemotecnico: "CCA", principal: false });
  const hijo = nodo(3, "Mecanizados", { nemotecnico: "MPL", principal: false, hijos: [nieto] });
  const ina = nodo(1, "Ingeniería Naval", { nemotecnico: "INA", hijos: [hijo] });
  const ctd = nodo(2, "Comunicaciones del Duero", { nemotecnico: "CTD" });
  const raices = [ina, ctd];

  it("excluye la propia empresa, sus descendientes y su padre actual", () => {
    // Mover MPL (hijo de INA, con CCA debajo): no INA (actual), ni MPL, ni CCA.
    expect(posicionesParaMover(raices, 3).map((p) => p.idpadre)).toEqual([null, 2]);
  });

  it("una raíz puede pasar bajo otra empresa, no bajo sí misma ni sus dependientes", () => {
    expect(posicionesParaMover(raices, 1).map((p) => p.idpadre)).toEqual([2]);
  });

  it("no ofrece la raíz a un contratista principal, que ya está en ella", () => {
    expect(posicionesParaMover(raices, 2).some((p) => p.idpadre === null)).toBe(false);
  });

  it("una participación de Telefónica sí puede pasar a la raíz, donde se convierte en principal", () => {
    const hps = nodo(5, "Participada", { principal: false });
    const posiciones = posicionesParaMover([ina, hps], 5);
    expect(posiciones[0]?.idpadre).toBeNull();
    expect(posiciones[0]?.aviso).toBe("Formará una UTE con: INA");
  });

  it("el aviso de UTE al mover a la raíz nombra a los principales actuales", () => {
    expect(posicionesParaMover(raices, 4)[0]).toMatchObject({
      idpadre: null,
      etiqueta: "Colocar aquí como contratista principal",
      aviso: "Formará una UTE con: INA, CTD",
    });
  });

  it("no ofrece donde la misma empresa ya está bajo ese padre", () => {
    // La empresa del nodo 6 (misma que la 2) ya cuelga de INA: no se le ofrece INA.
    const copia = nodo(6, "Comunicaciones del Duero", {
      nemotecnico: "CTD",
      principal: false,
      suministradorId: 2,
    });
    const ina2 = nodo(1, "Ingeniería Naval", { nemotecnico: "INA", hijos: [copia] });
    const ctd2 = nodo(2, "Comunicaciones del Duero", { nemotecnico: "CTD" });
    const otra = nodo(7, "Otra", { nemotecnico: "OTR", suministradorId: 2 });
    expect(posicionesParaMover([ina2, ctd2, otra], 7).map((p) => p.idpadre)).toEqual([6, 2]);
  });

  it("un nodo desconocido no tiene posiciones", () => {
    expect(posicionesParaMover(raices, 99)).toEqual([]);
  });
});

describe("puedeQuitar", () => {
  it("solo un nodo sin suministradores, aunque sea raíz", () => {
    expect(puedeQuitar(nodo(1, "A"))).toBe(true);
    expect(puedeQuitar(nodo(1, "A", { hijos: [nodo(2, "B")] }))).toBe(false);
  });
});

describe("recorrer el árbol", () => {
  const arbol = [nodo(1, "A", { hijos: [nodo(3, "C", { hijos: [nodo(4, "D")] })] }), nodo(2, "B")];
  it("lista las relaciones y encuentra el padre de cada una", () => {
    expect(idsDelArbol(arbol)).toEqual([1, 3, 4, 2]);
    expect(padreDe(arbol, 4)).toBe(3);
    expect(padreDe(arbol, 1)).toBeNull();
    expect(padreDe(arbol, 99)).toBeNull();
  });

  it("localiza un nodo junto a su padre por id de relación", () => {
    const encontrado = buscarNodo(arbol, 4);
    expect(encontrado?.nodo.nombre).toBe("D");
    expect(encontrado?.padre?.nombre).toBe("C");
    expect(buscarNodo(arbol, 1)?.padre).toBeNull();
    expect(buscarNodo(arbol, 99)).toBeNull();
  });
});

describe("evaluarDestino para arrastre directo", () => {
  const nieto = nodo(4, "Cables", { nemotecnico: "CCA", principal: false });
  const hijo = nodo(3, "Mecanizados", { nemotecnico: "MPL", principal: false, hijos: [nieto] });
  const ina = nodo(1, "Ingeniería Naval", { nemotecnico: "INA", hijos: [hijo] });
  const ctd = nodo(2, "Comunicaciones del Duero", { nemotecnico: "CTD" });
  const raices = [ina, ctd];

  it("valida añadir en la raíz y avisa de UTE cuando ya hay principales", () => {
    expect(evaluarDestino([], { tipo: "anadir", empresaId: 9 }, null)).toMatchObject({
      valido: true,
      etiquetaSuelta: "Soltar como contratista principal",
    });
    expect(evaluarDestino([ina], { tipo: "anadir", empresaId: 9 }, null)).toMatchObject({
      valido: true,
      etiquetaSuelta: "Formará UTE con INA",
    });
    expect(evaluarDestino(raices, { tipo: "anadir", empresaId: 9 }, null)).toMatchObject({
      valido: true,
      etiquetaSuelta: "Formará UTE con INA, CTD",
    });
  });

  it("valida añadir bajo un nodo y rechaza duplicados bajo el mismo padre", () => {
    expect(evaluarDestino([ina], { tipo: "anadir", empresaId: 9 }, 1)).toMatchObject({
      valido: true,
      etiquetaSuelta: "Soltar como suministrador de INA",
    });
    expect(evaluarDestino([ina], { tipo: "anadir", empresaId: 1 }, null)).toEqual({
      valido: false,
      motivo: "Ya existe en este nivel",
    });
    expect(evaluarDestino([ina], { tipo: "anadir", empresaId: 3 }, 1)).toEqual({
      valido: false,
      motivo: "Ya existe en este nivel",
    });
  });

  it("valida mover un nodo y rechaza ciclos, mismo nivel y duplicados", () => {
    expect(evaluarDestino(raices, { tipo: "mover", nodoId: 3 }, 2)).toMatchObject({
      valido: true,
      etiquetaSuelta: "Soltar como suministrador de CTD",
    });
    expect(evaluarDestino(raices, { tipo: "mover", nodoId: 3 }, null)).toMatchObject({
      valido: true,
      etiquetaSuelta: "Formará UTE con INA, CTD",
    });
    expect(evaluarDestino(raices, { tipo: "mover", nodoId: 3 }, 1)).toEqual({
      valido: false,
      motivo: "Ya está en este nivel",
    });
    expect(evaluarDestino(raices, { tipo: "mover", nodoId: 3 }, 3)).toEqual({
      valido: false,
      motivo: "No puede depender de sí misma",
    });
    expect(evaluarDestino(raices, { tipo: "mover", nodoId: 3 }, 4)).toEqual({
      valido: false,
      motivo: "No puede depender de sí misma",
    });
    expect(evaluarDestino(raices, { tipo: "mover", nodoId: 1 }, null)).toEqual({
      valido: false,
      motivo: "Ya está en este nivel",
    });
  });
});
