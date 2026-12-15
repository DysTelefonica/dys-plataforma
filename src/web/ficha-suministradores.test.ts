import { describe, expect, it } from "vitest";
import type { NodoSuministrador } from "../shared/ficha";
import {
  contarEmpresas,
  etiquetaUte,
  nombreUte,
  nombreVisible,
  principales,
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
