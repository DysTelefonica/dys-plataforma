import { describe, expect, it } from "vitest";
import { generarDatos } from "../src/server/seed-datos.js";
import { repartir } from "../src/server/seed-personas.js";

it("los correos de la semilla acaban en .test o .invalid", () => {
  const correos = Object.values(generarDatos("2026-03-15"))
    .flat()
    .flatMap((fila) => Object.values(fila))
    .filter((valor) => typeof valor === "string" && valor.includes("@"));
  expect(correos.length).toBeGreaterThan(0);
  for (const correo of correos) expect(correo).toMatch(/^[^@\s]+@[^@\s]+\.(?:test|invalid)$/);
});

describe("la lista de personas", () => {
  const persona = (id: number, papel: string, nombre = `Persona Prueba${id}`) => ({
    id,
    nombre,
    papel,
  });

  it("los dos primeros de cada papel se reparten las no conformidades", () => {
    const r = repartir([
      persona(9, "tecnico"),
      persona(8, "tecnico"),
      persona(6, "tecnico"),
      persona(5, "calidad"),
    ]);
    expect([r.tecnico1.id, r.tecnico2.id, r.calidad1.id, r.calidad2.id]).toEqual([9, 8, 5, 5]);
    expect(r.usuarios.map((u) => u.id)).toEqual([9, 8, 6, 5]);
  });

  it("si falta un papel, lo ocupa una inventada que no puede entrar", () => {
    const r = repartir([persona(1, "administrador")]);
    expect(r.usuarios.map((u) => u.id)).toEqual([1, 900_001, 900_002]);
  });

  it.each([
    ["vacía", []],
    ["con un papel desconocido", [persona(1, "otro")]],
    ["con un identificador repetido", [persona(1, "tecnico"), persona(1, "calidad", "Otra")]],
    ["con un nombre repetido", [persona(1, "tecnico", "Igual"), persona(2, "calidad", "igual")]],
    ["con un correo de más", [{ ...persona(1, "tecnico"), correo: "x@empresa.test" }]],
  ])("%s, no vale, y no repite ningún nombre", (_caso, lista) => {
    expect(() => repartir(lista)).toThrow("no es válida");
    expect(() => repartir(lista)).not.toThrow(/Persona|igual/);
  });
});
