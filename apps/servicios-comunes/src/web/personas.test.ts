import { describe, expect, it } from "vitest";
import {
  altaPor,
  anadirNombres,
  cambiosPersonas,
  quitarNombre,
  resumirPersonas,
  sugerencias,
} from "./personas";

describe("anadirNombres", () => {
  it("añade un nombre limpio de espacios", () => {
    expect(anadirNombres([], "  Persona   Prueba01 ")).toEqual({
      lista: ["Persona Prueba01"],
      errores: [],
    });
  });

  it("admite varios separados por comas y se salta los vacíos", () => {
    expect(anadirNombres(["A"], "B, ,C,")).toEqual({ lista: ["A", "B", "C"], errores: [] });
  });

  it("no repite un nombre aunque cambien las mayúsculas, y lo dice", () => {
    const r = anadirNombres(["Persona Prueba01"], "persona PRUEBA01, Otra Persona");
    expect(r.lista).toEqual(["Persona Prueba01", "Otra Persona"]);
    expect(r.errores).toEqual(["«persona PRUEBA01» ya está en la lista."]);
  });

  it("no pasa de 10 y explica cuál no se añadió", () => {
    const diez = Array.from({ length: 10 }, (_, i) => `N${i}`);
    expect(anadirNombres(diez, "Otro")).toEqual({
      lista: diez,
      errores: ["Como máximo 10 nombres: «Otro» no se ha añadido."],
    });
    expect(anadirNombres(diez.slice(0, 9), "Otro").lista).toHaveLength(10);
  });

  it("rechaza un nombre de más de 100 caracteres", () => {
    const r = anadirNombres([], "x".repeat(101));
    expect(r.lista).toEqual([]);
    expect(r.errores[0]).toContain("100 caracteres");
    expect(anadirNombres([], "x".repeat(100)).lista).toHaveLength(1);
  });

  it("rechaza un nombre con control de dirección o caracteres de ancho cero, sin citarlo", () => {
    const r = anadirNombres(["Ana"], "Pedro\u202Elis, Luz\u200Bia, Marta");
    expect(r.lista).toEqual(["Ana", "Marta"]);
    expect(r.errores).toHaveLength(2);
    for (const e of r.errores) {
      expect(e).toBe("Un nombre lleva un carácter invisible que no se puede guardar.");
    }
  });

  it("quitar deja el resto en su orden", () => {
    expect(quitarNombre(["A", "B", "C"], "B")).toEqual(["A", "C"]);
  });
});

describe("sugerencias", () => {
  const tareas = [
    { solicitantes: ["Persona Prueba01"], resolutores: ["Equipo Desarrollo"] },
    { solicitantes: ["persona prueba01", "Álvaro Prueba"], resolutores: [] },
    { solicitantes: ["Persona Prueba02"], resolutores: ["Equipo Desarrollo"] },
  ];

  it("ordena por uso y no repite el mismo nombre escrito de otra forma", () => {
    expect(sugerencias(tareas, "", [])).toEqual([
      "Equipo Desarrollo",
      "Persona Prueba01",
      "Álvaro Prueba",
      "Persona Prueba02",
    ]);
  });

  it("filtra por lo escrito sin acentos y omite lo ya elegido", () => {
    expect(sugerencias(tareas, "alvaro", [])).toEqual(["Álvaro Prueba"]);
    expect(sugerencias(tareas, "prueba0", ["PERSONA PRUEBA01"])).toEqual(["Persona Prueba02"]);
  });

  it("limita el número de sugerencias", () => {
    expect(sugerencias(tareas, "", [], 2)).toHaveLength(2);
  });
});

describe("tarjeta y detalle", () => {
  it("resume en los primeros y «+n»", () => {
    expect(resumirPersonas(["A", "B", "C", "D"])).toEqual({ primeros: ["A", "B"], resto: 2 });
    expect(resumirPersonas(["A"])).toEqual({ primeros: ["A"], resto: 0 });
    expect(resumirPersonas([])).toEqual({ primeros: [], resto: 0 });
  });

  it("«Dada de alta por» solo si el autor no es solicitante", () => {
    expect(altaPor("Persona Prueba01", ["persona prueba01", "Otra"])).toBeNull();
    expect(altaPor("Persona Prueba01", ["Otra"])).toBe("Persona Prueba01");
  });
});

describe("cambiosPersonas", () => {
  const antes = { solicitantes: ["A"], resolutores: ["X"] };

  it("envía solo la lista que cambia", () => {
    expect(cambiosPersonas(antes, { solicitantes: ["A"], resolutores: ["X", "Y"] })).toEqual({
      resolutores: ["X", "Y"],
    });
    expect(cambiosPersonas(antes, { solicitantes: ["B"], resolutores: ["X"] })).toEqual({
      solicitantes: ["B"],
    });
  });

  it("vaciar los resolutores es un cambio; sin cambios no se envía nada", () => {
    expect(cambiosPersonas(antes, { solicitantes: ["A"], resolutores: [] })).toEqual({
      resolutores: [],
    });
    expect(cambiosPersonas(antes, antes)).toEqual({});
  });
});
