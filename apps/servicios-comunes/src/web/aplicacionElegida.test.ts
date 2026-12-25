import { describe, expect, it } from "vitest";
import {
  aplicacionDeLaDireccion,
  avisoRecuerdo,
  claveAlmacen,
  guardarElegida,
  hayElegidaGuardada,
  hayVariasAplicaciones,
  leerElegida,
  RETIRADAS,
  resolverElegida,
  TODAS,
} from "./aplicacionElegida";

const claves = ["alfa", "beta", "gamma"];
const almacen = () => {
  const datos = new Map<string, string>();
  return {
    datos,
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => void datos.set(k, v),
  };
};

describe("aplicación elegida", () => {
  it("recuerda la última elección de cada persona por separado", () => {
    const a = almacen();
    guardarElegida(a, "Persona Prueba01", "beta");
    guardarElegida(a, "Persona Prueba02", "gamma");
    expect(a.datos.get(claveAlmacen("Persona Prueba01"))).toBe("beta");
    expect(leerElegida(a, "Persona Prueba01", claves, false)).toBe("beta");
    expect(leerElegida(a, "Persona Prueba02", claves, false)).toBe("gamma");
    expect(leerElegida(a, "Persona Prueba03", claves, false)).toBe(TODAS);
  });

  it("ignora una aplicación guardada que la persona ya no tiene", () => {
    expect(resolverElegida("zeta", claves, false)).toBe(TODAS);
  });

  it("«retiradas» solo existe para el administrador general", () => {
    expect(resolverElegida(RETIRADAS, claves, true)).toBe(RETIRADAS);
    expect(resolverElegida(RETIRADAS, claves, false)).toBe(TODAS);
  });

  it("con una sola aplicación es esa, y no hay selector", () => {
    expect(resolverElegida(TODAS, ["alfa"], false)).toBe("alfa");
    expect(resolverElegida(RETIRADAS, ["alfa"], true)).toBe("alfa");
    expect(hayVariasAplicaciones(["alfa"])).toBe(false);
    expect(hayVariasAplicaciones(claves)).toBe(true);
  });

  it("sin almacenamiento o si falla, parte de «todas» y no revienta", () => {
    expect(leerElegida(null, "x", claves, false)).toBe(TODAS);
    const roto = {
      getItem: () => {
        throw new Error("bloqueado");
      },
      setItem: () => {
        throw new Error("bloqueado");
      },
    };
    expect(leerElegida(roto, "x", claves, false)).toBe(TODAS);
    expect(() => guardarElegida(roto, "x", "alfa")).not.toThrow();
  });
});

describe("aviso de que se recuerda la elección", () => {
  it("no se dice mientras no haya ninguna elección, ni guardada ni hecha ahora", () => {
    const a = almacen();
    expect(hayElegidaGuardada(a, "Persona Prueba01")).toBe(false);
    expect(avisoRecuerdo({ varias: true, haElegido: false })).toBe("");
  });

  it("tras elegir, o con una elección guardada de antes, se dice sin repetir el nombre de la aplicación", () => {
    const a = almacen();
    guardarElegida(a, "Persona Prueba01", "beta");
    expect(hayElegidaGuardada(a, "Persona Prueba01")).toBe(true);
    expect(hayElegidaGuardada(a, "Persona Prueba02")).toBe(false);
    expect(avisoRecuerdo({ varias: true, haElegido: true })).toBe(
      " Se recordará su elección la próxima vez.",
    );
  });

  it("con una sola aplicación no hay elección que recordar", () => {
    expect(avisoRecuerdo({ varias: false, haElegido: true })).toBe("");
  });

  it("un almacenamiento que falla no impide seguir", () => {
    const roto = {
      getItem: () => {
        throw new Error("sin acceso");
      },
      setItem: () => {},
    };
    expect(hayElegidaGuardada(roto, "Persona Prueba01")).toBe(false);
    expect(hayElegidaGuardada(null, "Persona Prueba01")).toBe(false);
  });
});

describe("aplicación de la dirección", () => {
  it.each([
    ["/desarrollo/", null],
    ["/desarrollo/tareas", null],
    ["/desarrollo/tareas/", null],
    ["/desarrollo/tareas/nc", "nc"],
    ["/desarrollo/tareas/nc/", "nc"],
    ["/desarrollo/tareas/Otra", "Otra"],
    ["/desarrollo/tareas/nc/otra", null],
    ["/desarrollo/catalogo/nc", null],
    ["/tareas/nc", null],
  ])("%s", (camino, esperada) => {
    expect(aplicacionDeLaDireccion(camino, "/desarrollo/")).toBe(esperada);
  });
});
