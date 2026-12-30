import { describe, expect, it } from "vitest";
import { AMBITOS } from "../shared/ambitos";
import {
  ambitosElegidos,
  avisoRojo,
  describirAmbitos,
  leerTodo,
  nivelesDeAplicacion,
  ponerAplicacion,
  ponerParte,
  resumenDe,
  type Seleccion,
  seleccionVacia,
  valorDeAplicacion,
  valoresDe,
} from "./ambitos-token";

const tablero = AMBITOS.find((a) => a.clave === "tablero");
const expedientes = AMBITOS.find((a) => a.clave === "expedientes");
const personas = AMBITOS.find((a) => a.clave === "personas");
if (!tablero || !expedientes || !personas) throw new Error("Falta una aplicación del catálogo");
const parte = (app: typeof tablero, clave: string) => {
  const p = app.partes.find((x) => x.clave === clave);
  if (!p) throw new Error(clave);
  return p;
};
const vacia = seleccionVacia(AMBITOS);

describe("niveles de cada parte", () => {
  it("la pantalla ofrece solo los que la parte tiene", () => {
    expect(valoresDe(parte(tablero, "tareas"))).toEqual([0, 1, 2]);
    expect(valoresDe(parte(tablero, "aprobar"))).toEqual([0, 2]);
    expect(valoresDe(parte(tablero, "informes"))).toEqual([0, 1]);
    expect(nivelesDeAplicacion(tablero).map((n) => n.valor)).toEqual([0, 1, 2]);
    expect(nivelesDeAplicacion(expedientes).map((n) => n.valor)).toEqual([0, 1]);
  });
});

describe("el nivel de una aplicación", () => {
  it("«Leer» deja aprobar sin acceso y lo demás en leer, y no es «Personalizado»", () => {
    const s = ponerAplicacion(tablero, vacia, 1);
    expect(s.tablero).toEqual({ tareas: 1, vinculos: 1, aprobar: 0, catalogo: 1, informes: 1 });
    expect(valorDeAplicacion(tablero, s)).toBe(1);
  });

  it("«Leer y cambiar» incluye aprobar y deja informes en leer, y no es «Personalizado»", () => {
    const s = ponerAplicacion(tablero, vacia, 2);
    expect(s.tablero).toEqual({ tareas: 2, vinculos: 2, aprobar: 2, catalogo: 2, informes: 1 });
    expect(valorDeAplicacion(tablero, s)).toBe(2);
  });

  it("«Sin acceso» lo quita todo", () => {
    const s = ponerAplicacion(tablero, ponerAplicacion(tablero, vacia, 2), 0);
    expect(valorDeAplicacion(tablero, s)).toBe(0);
    expect(ambitosElegidos(AMBITOS, s)).toEqual([]);
  });

  it("si las partes difieren, es «Personalizado»", () => {
    const base = ponerAplicacion(tablero, vacia, 1);
    const s = ponerParte(tablero, base, parte(tablero, "tareas"), 2);
    expect(valorDeAplicacion(tablero, s)).toBeNull();
    expect(valorDeAplicacion(tablero, ponerParte(tablero, s, parte(tablero, "tareas"), 1))).toBe(1);
  });

  it("elegir aprobar solo, sin lo demás, también es «Personalizado»", () => {
    const s = ponerParte(tablero, vacia, parte(tablero, "aprobar"), 2);
    expect(valorDeAplicacion(tablero, s)).toBeNull();
  });

  it("una parte no admite un nivel que no tiene", () => {
    const s = ponerParte(tablero, vacia, parte(tablero, "aprobar"), 1);
    expect(s.tablero?.aprobar).toBe(0);
    const t = ponerParte(tablero, vacia, parte(tablero, "informes"), 2);
    expect(t.tablero?.informes).toBe(0);
  });

  it("no cambia la selección de la que parte", () => {
    const antes = JSON.stringify(vacia);
    ponerAplicacion(tablero, vacia, 2);
    expect(JSON.stringify(vacia)).toBe(antes);
  });
});

describe("lo que se envía", () => {
  it("«Leer» no lleva aprobar; «Leer y cambiar» sí, e informes solo leer", () => {
    expect(ambitosElegidos(AMBITOS, ponerAplicacion(tablero, vacia, 1))).toEqual([
      "tablero.tareas:leer",
      "tablero.vinculos:leer",
      "tablero.catalogo:leer",
      "tablero.informes:leer",
    ]);
    expect(ambitosElegidos(AMBITOS, ponerAplicacion(tablero, vacia, 2))).toEqual([
      "tablero.tareas:cambiar",
      "tablero.vinculos:cambiar",
      "tablero.aprobar:cambiar",
      "tablero.catalogo:cambiar",
      "tablero.informes:leer",
    ]);
  });

  it("tareas:cambiar solo no incluye aprobar", () => {
    const s = ponerParte(tablero, vacia, parte(tablero, "tareas"), 2);
    expect(ambitosElegidos(AMBITOS, s)).toEqual(["tablero.tareas:cambiar"]);
  });

  it("«Leer todo» solo toca lo disponible", () => {
    const s: Seleccion = leerTodo(AMBITOS);
    const elegidos = ambitosElegidos(AMBITOS, s);
    expect(
      elegidos.every(
        (a) =>
          a.startsWith("tablero.") ||
          a.startsWith("expedientes.") ||
          a.startsWith("personas.") ||
          a.startsWith("permisos."),
      ),
    ).toBe(true);
    expect(elegidos.some((a) => a.startsWith("nc."))).toBe(false);
    expect(valorDeAplicacion(tablero, s)).toBe(1);
    expect(valorDeAplicacion(expedientes, s)).toBe(1);
    expect(valorDeAplicacion(personas, s)).toBe(1);
    expect(
      describirAmbitos(ambitosElegidos(AMBITOS, ponerAplicacion(expedientes, vacia, 1))),
    ).toEqual(["Expedientes: leer"]);
  });
});

describe("partes que la instalación apaga", () => {
  const sinCatalogo: typeof tablero = {
    ...tablero,
    partes: tablero.partes.map((p) => (p.clave === "catalogo" ? { ...p, disponible: false } : p)),
  };

  it("los niveles de la aplicación las dejan sin acceso y no cuentan como «Personalizado»", () => {
    const s = ponerAplicacion(sinCatalogo, vacia, 2);
    expect(s.tablero).toEqual({ tareas: 2, vinculos: 2, aprobar: 2, catalogo: 0, informes: 1 });
    expect(valorDeAplicacion(sinCatalogo, s)).toBe(2);
    expect(ambitosElegidos([sinCatalogo], s)).not.toContain("tablero.catalogo:cambiar");
  });

  it("no se pueden elegir una a una", () => {
    const catalogo = parte(sinCatalogo, "catalogo");
    const s = ponerParte(sinCatalogo, vacia, catalogo, 1);
    expect(s.tablero?.catalogo).toBe(0);
  });
});

describe("el resumen «Este token podrá»", () => {
  const textos = (s: Seleccion) => resumenDe(AMBITOS, s).map((r) => `${r.nombre}: ${r.texto}`);

  it("sin nada, no dice nada", () => {
    expect(textos(vacia)).toEqual([]);
  });

  it("«Leer» y «Leer y cambiar»; este último dice con claridad que incluye aprobar y rechazar", () => {
    expect(textos(ponerAplicacion(tablero, vacia, 1))).toEqual(["Tablero de mejoras: leer"]);
    expect(textos(ponerAplicacion(tablero, vacia, 2))).toEqual([
      "Tablero de mejoras: leer y cambiar, incluido aprobar y rechazar",
    ]);
  });

  it("«Personalizado» enumera las partes con su nivel", () => {
    const s = ponerParte(tablero, ponerAplicacion(tablero, vacia, 1), parte(tablero, "tareas"), 2);
    expect(textos(s)).toEqual([
      "Tablero de mejoras: tareas (leer y cambiar), issues y PR de GitHub (leer), catálogo de funciones (leer), informes (leer)",
    ]);
    const solo = ponerParte(tablero, vacia, parte(tablero, "aprobar"), 2);
    expect(textos(solo)).toEqual(["Tablero de mejoras: aprobar y rechazar"]);
  });
});

describe("el aviso rojo", () => {
  // Con todo disponible, como cuando lo esté.
  const todo = AMBITOS.map((a) => ({ ...a, disponible: true }));
  const personasDisponible = todo.find((a) => a.clave === "personas") ?? personas;
  const sinElegir = seleccionVacia(todo);

  it("sale si se puede cambiar Personas o Permisos, y no con leer ni con el tablero", () => {
    expect(avisoRojo(todo, ponerAplicacion(tablero, sinElegir, 2))).toBe(false);
    expect(avisoRojo(todo, ponerAplicacion(personasDisponible, sinElegir, 1))).toBe(false);
    expect(avisoRojo(todo, ponerAplicacion(personasDisponible, sinElegir, 2))).toBe(true);
    const parcial = ponerParte(personasDisponible, sinElegir, parte(personas, "datos"), 2);
    expect(avisoRojo(todo, parcial)).toBe(true);
  });

  it("ni siquiera Personas se puede dar cuando está apagada en el catálogo", () => {
    const personasApagada = { ...personas, disponible: false };
    const catalogoApagado = AMBITOS.map((a) => (a.clave === "personas" ? personasApagada : a));
    expect(avisoRojo(catalogoApagado, ponerAplicacion(personasApagada, vacia, 2))).toBe(false);
    expect(avisoRojo(AMBITOS, ponerAplicacion(personas, vacia, 2))).toBe(true);
  });
});

describe("los ámbitos de un token en la lista", () => {
  it("lo que coincide con un nivel se dice con el nivel", () => {
    expect(describirAmbitos(ambitosElegidos(AMBITOS, ponerAplicacion(tablero, vacia, 1)))).toEqual([
      "Tablero de mejoras: leer",
    ]);
    expect(describirAmbitos(ambitosElegidos(AMBITOS, ponerAplicacion(tablero, vacia, 2)))).toEqual([
      "Tablero de mejoras: leer y cambiar, incluido aprobar y rechazar",
    ]);
  });

  it("lo demás se enumera por partes, sin dar por incluido lo que no está", () => {
    expect(describirAmbitos(["tablero.tareas:cambiar"])).toEqual([
      "Tablero de mejoras: tareas (leer y cambiar)",
    ]);
    expect(describirAmbitos(["tablero.informes:leer", "tablero.tareas:leer"])).toEqual([
      "Tablero de mejoras: tareas (leer), informes (leer)",
    ]);
  });

  it("un ámbito que ya no está en el catálogo se enseña tal cual", () => {
    expect(describirAmbitos(["otra.cosa:leer"])).toEqual(["otra.cosa:leer"]);
  });
});
