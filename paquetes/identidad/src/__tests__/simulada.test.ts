import { describe, expect, it } from "vitest";
import { crearIdentidadSimulada } from "../simulada.js";

const crearIdentidad = () => ({
  usuarioId: "u-1",
  nombre: "Persona de prueba",
  datos: { etiquetas: ["a"] },
});
const peticion = {} as never;

describe("crearIdentidadSimulada", () => {
  it.each([["production"], [undefined], [""], ["Development"]])(
    "lanza al crearse con entorno %j",
    (entorno) => {
      expect(() => crearIdentidadSimulada({ entorno, identidad: crearIdentidad() })).toThrow(Error);
    },
  );

  it.each([["development"], ["test"]])("funciona con entorno %s", async (entorno) => {
    const resolver = crearIdentidadSimulada({ entorno, identidad: crearIdentidad() });
    expect(await resolver(peticion)).toEqual(crearIdentidad());
  });

  it("devuelve copias independientes en cada llamada", async () => {
    const original = crearIdentidad();
    const resolver = crearIdentidadSimulada({ entorno: "test", identidad: original });
    const a = await resolver(peticion);
    const b = await resolver(peticion);
    expect(a).not.toBe(b);
    expect(a?.datos).not.toBe(b?.datos);
    a?.datos.etiquetas.push("mutada");
    expect(await resolver(peticion)).toEqual(crearIdentidad());
  });
});
