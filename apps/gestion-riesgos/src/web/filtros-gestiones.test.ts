import { describe, expect, it } from "vitest";
import { escribirFiltros, leerFiltros } from "./filtros-gestiones";

const persona = (rol: "administrador" | "calidad" | "tecnico") => ({
  nombre: "Persona Prueba01",
  rol,
});

describe("filtros del buscador en la dirección", () => {
  it.each([
    ["administrador", "", ""],
    ["calidad", "", "Persona Prueba01"],
    ["tecnico", "Persona Prueba01", ""],
  ] as const)("%s empieza con las activas y su propio filtro", (rol, responsable, calidad) => {
    expect(leerFiltros(new URLSearchParams(), persona(rol))).toEqual({
      q: "",
      estado: "activas",
      responsable,
      calidad,
    });
  });

  it("la dirección conserva los filtros quitados a propósito", () => {
    const todo = { q: "", estado: "todas", responsable: "", calidad: "" } as const;
    const params = escribirFiltros(todo, persona("tecnico"));
    expect(params.toString()).toBe("estado=todas&responsable=");
    expect(leerFiltros(params, persona("tecnico"))).toEqual(todo);
  });

  it("los filtros iniciales no ensucian la dirección y un estado no válido se ignora", () => {
    const iniciales = leerFiltros(new URLSearchParams("estado=otro"), persona("calidad"));
    expect(iniciales.estado).toBe("activas");
    expect(escribirFiltros(iniciales, persona("calidad")).toString()).toBe("");
  });
});
