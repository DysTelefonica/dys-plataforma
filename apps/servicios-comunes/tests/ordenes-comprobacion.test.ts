import { describe, expect, it } from "vitest";
import type { Dato } from "../src/shared/ordenes.js";
import { type Declarada, problemasDeCobertura } from "./ordenes-ayudas.js";

/*
 * La comprobación de cobertura se prueba con entradas pequeñas e inventadas: cada regla tiene su caso en rojo,
 * y uno que cuadra. La prueba contra el servidor real está en ordenes.test.ts.
 */

const deRuta = (nombre: string): Dato => ({
  nombre,
  tipo: "entero",
  requerido: true,
  donde: "ruta",
  ayuda: "Un número.",
  limites: {},
});
const orden = (
  nombre: string,
  metodo: "GET" | "POST" | "PUT",
  ruta: string,
  extra: Partial<Declarada> = {},
): Declarada => ({ nombre, metodo, ruta, datos: [], siguientes: [], ...extra });

const MOTIVO = "Porque sí.";
const comprobar = (
  rutas: string[],
  ordenes: Declarada[],
  excepciones: Record<string, string> = {},
  varias: Record<string, number> = {},
) => problemasDeCobertura({ rutas, ordenes, excepciones, varias });

describe("la comprobación de cobertura", () => {
  it("no encuentra nada si cada ruta tiene su orden o su excepción con motivo", () => {
    expect(
      comprobar(
        ["GET /api/cosas", "GET /api/cosas/:id", "GET /api/salud", "GET /pagina"],
        [
          orden("listar-cosas", "GET", "/api/cosas", { siguientes: ["ver-cosa"] }),
          orden("ver-cosa", "GET", "/api/cosas/:id", { datos: [deRuta("id")] }),
        ],
        { "GET /api/salud": MOTIVO },
      ),
    ).toEqual([]);
  });

  it("una ruta de /api sin orden ni excepción es un problema; una fuera de /api, no", () => {
    expect(comprobar(["GET /api/cosas", "GET /pagina"], [])).toEqual([
      "La ruta GET /api/cosas no tiene orden ni excepción.",
    ]);
  });

  it("una orden que apunta a una ruta que no existe es un problema", () => {
    expect(
      comprobar(
        ["GET /api/cosas"],
        [orden("listar", "GET", "/api/cosas"), orden("borrar", "POST", "/api/borrar")],
      ),
    ).toEqual(["La orden «borrar» apunta a POST /api/borrar, que no es una ruta del servidor."]);
  });

  it("un método distinto del de la ruta cuenta como ruta que no existe", () => {
    expect(comprobar(["POST /api/cosas"], [orden("crear", "PUT", "/api/cosas")])).toEqual([
      "La orden «crear» apunta a PUT /api/cosas, que no es una ruta del servidor.",
      "La ruta POST /api/cosas no tiene orden ni excepción.",
    ]);
  });

  it("una excepción sin motivo no vale", () => {
    expect(comprobar(["GET /api/salud"], [], { "GET /api/salud": "  " })).toEqual([
      "La excepción GET /api/salud no dice su motivo.",
    ]);
  });

  it("una excepción de una ruta que ya no existe sobra", () => {
    expect(comprobar([], [], { "GET /api/antigua": MOTIVO })).toEqual([
      "La excepción GET /api/antigua no es una ruta del servidor: sobra.",
    ]);
  });

  it("una excepción de una ruta que ya tiene orden sobra", () => {
    expect(
      comprobar(["GET /api/cosas"], [orden("listar", "GET", "/api/cosas")], {
        "GET /api/cosas": MOTIVO,
      }),
    ).toEqual([
      "La ruta GET /api/cosas está en las excepciones y la cubre «listar»: sobra la excepción.",
    ]);
  });

  it("dos órdenes sobre la misma ruta son un problema salvo que se haya dicho", () => {
    const dos = [orden("uno", "POST", "/api/cosas"), orden("dos", "POST", "/api/cosas")];
    expect(comprobar(["POST /api/cosas"], dos)).toEqual([
      "La ruta POST /api/cosas la cubren 2 órdenes (uno,dos) y debe cubrirla 1.",
    ]);
    expect(comprobar(["POST /api/cosas"], dos, {}, { "POST /api/cosas": 2 })).toEqual([]);
  });

  it("una ruta que debía tener dos órdenes y solo tiene una es un problema", () => {
    expect(
      comprobar(
        ["POST /api/cosas"],
        [orden("uno", "POST", "/api/cosas")],
        {},
        { "POST /api/cosas": 2 },
      ),
    ).toEqual(["La ruta POST /api/cosas la cubren 1 órdenes (uno) y debe cubrirla 2."]);
  });

  it("decir que una ruta inexistente tiene varias órdenes es un problema", () => {
    expect(comprobar([], [], {}, { "POST /api/cosas": 2 })).toEqual([
      "La ruta POST /api/cosas, con varias órdenes, no es una ruta del servidor.",
    ]);
  });

  it("un nombre repetido es un problema", () => {
    expect(
      comprobar(
        ["GET /api/a", "GET /api/b"],
        [orden("igual", "GET", "/api/a"), orden("igual", "GET", "/api/b")],
      ),
    ).toEqual(["El nombre «igual» está repetido."]);
  });

  it("una orden «siguiente» que no existe es un problema", () => {
    expect(comprobar(["GET /api/a"], [orden("a", "GET", "/api/a", { siguientes: ["b"] })])).toEqual(
      ["La orden «a» nombra a «b», que no existe."],
    );
  });

  it("los datos de la ruta tienen que ser exactamente sus :parametros", () => {
    expect(comprobar(["GET /api/a/:id"], [orden("a", "GET", "/api/a/:id")])).toEqual([
      "La orden «a» declara como datos de la ruta [] y la ruta tiene [id].",
    ]);
    expect(
      comprobar(["GET /api/a"], [orden("a", "GET", "/api/a", { datos: [deRuta("id")] })]),
    ).toEqual(["La orden «a» declara como datos de la ruta [id] y la ruta tiene []."]);
  });
});
