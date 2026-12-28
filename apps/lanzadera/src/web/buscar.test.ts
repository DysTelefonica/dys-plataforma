import { describe, expect, it } from "vitest";
import { anuncioDeAplicaciones, anuncioDeResultados, filtrarPorNombre, normalizar } from "./buscar";

const personas = [
  { id: 1, nombre: "Ángela Núñez Prueba" },
  { id: 2, nombre: "Persona Prueba02" },
  { id: 3, nombre: "ÓSCAR Pruebas" },
  { id: 4, nombre: "Persona Desactivada" },
];

describe("normalizar", () => {
  it("quita acentos y diéresis y pasa a minúsculas", () => {
    expect(normalizar("ÁÉÍÓÚ áéíóú Üñ")).toBe("aeiou aeiou un");
  });
});

describe("filtrarPorNombre", () => {
  it("con el campo vacío o solo con espacios devuelve todos, también los desactivados", () => {
    expect(filtrarPorNombre(personas, "")).toEqual(personas);
    expect(filtrarPorNombre(personas, "   ")).toEqual(personas);
  });

  it("busca los nombres que contienen el texto, en cualquier parte", () => {
    expect(filtrarPorNombre(personas, "prueba").map((p) => p.id)).toEqual([1, 2, 3]);
    expect(filtrarPorNombre(personas, "a02").map((p) => p.id)).toEqual([2]);
  });

  it("no distingue mayúsculas ni acentos, en ninguno de los dos lados", () => {
    expect(filtrarPorNombre(personas, "angela nunez").map((p) => p.id)).toEqual([1]);
    expect(filtrarPorNombre(personas, "ÁNGELA").map((p) => p.id)).toEqual([1]);
    expect(filtrarPorNombre(personas, "oscar").map((p) => p.id)).toEqual([3]);
    expect(filtrarPorNombre(personas, "óscar").map((p) => p.id)).toEqual([3]);
  });

  it("sin coincidencias devuelve una lista vacía", () => {
    expect(filtrarPorNombre(personas, "zzz")).toEqual([]);
  });

  it("el texto se toma tal cual: no es una expresión regular", () => {
    expect(filtrarPorNombre(personas, ".*")).toEqual([]);
  });
});

describe("anuncioDeResultados", () => {
  it("con el campo vacío cuenta todas las personas", () => {
    expect(anuncioDeResultados(4, "")).toBe("4 personas.");
    expect(anuncioDeResultados(1, "")).toBe("1 persona.");
  });

  it("con texto cuenta las encontradas", () => {
    expect(anuncioDeResultados(3, "prueba")).toBe("3 personas encontradas.");
    expect(anuncioDeResultados(1, "prueba")).toBe("1 persona encontrada.");
  });

  it("sin resultados lo dice con claridad y repite lo buscado", () => {
    expect(anuncioDeResultados(0, " zzz ")).toBe("Ninguna persona coincide con «zzz».");
  });
});

describe("anuncioDeAplicaciones", () => {
  it("con el campo vacío cuenta todas las aplicaciones", () => {
    expect(anuncioDeAplicaciones(12, "")).toBe("12 aplicaciones.");
    expect(anuncioDeAplicaciones(1, "")).toBe("1 aplicación.");
  });

  it("con texto cuenta las encontradas", () => {
    expect(anuncioDeAplicaciones(3, "exp")).toBe("3 aplicaciones encontradas.");
    expect(anuncioDeAplicaciones(1, "exp")).toBe("1 aplicación encontrada.");
  });

  it("sin resultados lo dice con claridad y repite lo buscado", () => {
    expect(anuncioDeAplicaciones(0, " zzz ")).toBe("Ninguna aplicación coincide con «zzz».");
  });
});
