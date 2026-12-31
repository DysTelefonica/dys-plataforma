import { describe, expect, it } from "vitest";
import type { Funcion, Respuesta, ResultadoFuncion } from "../shared/catalogo";
import {
  filtrarFunciones,
  filtrarResultados,
  hayDiscrepancia,
  notaDeUso,
  progreso,
  progresoPorArea,
} from "./catalogo-filtros";

const f = (id: string, area: string, nombre: string, extra: Partial<Funcion> = {}): Funcion => ({
  id,
  area,
  nombre,
  descripcion: "Abre la pantalla de búsqueda",
  donde: "Menú principal › Búsqueda",
  quien: "Todos los usuarios",
  uso: "normal",
  ...extra,
});
const FUNCIONES = [
  f("EXP-008", "a1", "Aviso de tareas pendientes"),
  f("EXP-014", "a1", "Búsqueda por palabra clave"),
  f("EXP-016", "a2", "Búsqueda completa", { descripcion: "Muestra el diálogo de ayuda" }),
  f("EXP-017", "a2", "Exportar a Excel"),
];
const r = (decision: Respuesta["decision"], comentario = ""): Respuesta => ({
  decision,
  comentario,
});
const RESPUESTAS: Record<string, Respuesta> = {
  "EXP-008": r("queda"),
  "EXP-014": r("depreca", "Ya no"),
  "EXP-016": r(null, "Solo comento"),
};
const ids = (fs: Funcion[]) => fs.map((x) => x.id);
const TODAS = { estado: "todas", area: "", texto: "" } as const;

describe("filtrarFunciones", () => {
  it("«Todas» no filtra", () => {
    expect(ids(filtrarFunciones(FUNCIONES, RESPUESTAS, TODAS))).toEqual([
      "EXP-008",
      "EXP-014",
      "EXP-016",
      "EXP-017",
    ]);
  });

  it("pendientes y respondidas se deciden por la decisión: un comentario solo no responde", () => {
    expect(ids(filtrarFunciones(FUNCIONES, RESPUESTAS, { ...TODAS, estado: "pend" }))).toEqual([
      "EXP-016",
      "EXP-017",
    ]);
    expect(ids(filtrarFunciones(FUNCIONES, RESPUESTAS, { ...TODAS, estado: "resp" }))).toEqual([
      "EXP-008",
      "EXP-014",
    ]);
  });

  it.each([
    ["queda", ["EXP-008"]],
    ["depreca", ["EXP-014"]],
    ["nose", []],
  ] as const)("filtra por decisión %s", (estado, esperado) => {
    expect(ids(filtrarFunciones(FUNCIONES, RESPUESTAS, { ...TODAS, estado }))).toEqual(esperado);
  });

  it("filtra por área", () => {
    expect(ids(filtrarFunciones(FUNCIONES, RESPUESTAS, { ...TODAS, area: "a2" }))).toEqual([
      "EXP-016",
      "EXP-017",
    ]);
  });

  it("busca sin distinguir mayúsculas ni tildes en código, nombre, descripción y lugar", () => {
    const buscar = (texto: string) =>
      ids(filtrarFunciones(FUNCIONES, RESPUESTAS, { ...TODAS, texto }));
    expect(buscar("exp-017")).toEqual(["EXP-017"]);
    expect(buscar("BUSQUEDA")).toEqual(["EXP-008", "EXP-014", "EXP-016", "EXP-017"]);
    expect(buscar("dialogo")).toEqual(["EXP-016"]);
    expect(buscar("  excel ")).toEqual(["EXP-017"]);
    expect(buscar("inexistente")).toEqual([]);
  });

  it("combina estado, área y texto", () => {
    expect(
      ids(filtrarFunciones(FUNCIONES, RESPUESTAS, { estado: "pend", area: "a2", texto: "excel" })),
    ).toEqual(["EXP-017"]);
  });
});

describe("progreso", () => {
  it("cuenta las respondidas (con decisión) sobre el total", () => {
    expect(progreso(FUNCIONES, RESPUESTAS)).toEqual({ respondidas: 2, total: 4, porcentaje: 50 });
    expect(progreso(FUNCIONES, {})).toEqual({ respondidas: 0, total: 4, porcentaje: 0 });
  });

  it("ignora respuestas de funciones que ya no están en el catálogo", () => {
    expect(progreso(FUNCIONES, { "EXP-999": r("queda") }).respondidas).toBe(0);
  });

  it("cuenta las retiradas y no las añadidas después del cierre, tampoco por área", () => {
    const funciones = [
      f("EXP-083", "a1", "Retirada", { marca: "retirada" }),
      f("EXP-084", "a1", "Vigente"),
      f("EXP-186", "a1", "Nueva", { marca: "posterior" }),
    ];
    const respuestas = { "EXP-083": r("queda"), "EXP-186": r("queda") };
    expect(progreso(funciones, respuestas)).toEqual({ respondidas: 1, total: 2, porcentaje: 50 });
    expect(progresoPorArea(funciones, respuestas)).toEqual({ a1: { respondidas: 1, total: 2 } });
    expect(ids(filtrarFunciones(funciones, {}, { ...TODAS, estado: "pend" }))).toEqual([
      "EXP-083",
      "EXP-084",
    ]);
  });

  it("lo desglosa por área", () => {
    expect(progresoPorArea(FUNCIONES, RESPUESTAS)).toEqual({
      a1: { respondidas: 2, total: 2 },
      a2: { respondidas: 0, total: 2 },
    });
  });
});

describe("notaDeUso", () => {
  it("avisa del uso escaso o nulo con las frases del formulario original", () => {
    expect(notaDeUso("normal")).toBeNull();
    expect(notaDeUso("escaso")).toBe(
      "Nota del equipo técnico: parece utilizarse poco o sólo en situaciones concretas.",
    );
    expect(notaDeUso("sin_uso")).toBe(
      "Nota del equipo técnico: no hemos encontrado ninguna forma de usar esta función hoy o parece no funcionar.",
    );
  });
});

const res = (id: string, queda: number, depreca: number, nose = 0): ResultadoFuncion => ({
  id,
  queda,
  depreca,
  nose,
  sinRespuesta: 0,
  comentarios: [],
});
const RESULTADOS = [
  res("EXP-008", 2, 1),
  res("EXP-014", 3, 0),
  res("EXP-016", 0, 2, 1),
  res("EXP-017", 1, 1),
];

describe("resultados", () => {
  it("hay discrepancia cuando unas personas dicen «se queda» y otras «se depreca»", () => {
    expect(hayDiscrepancia(res("x", 1, 1))).toBe(true);
    expect(hayDiscrepancia(res("x", 3, 0, 2))).toBe(false);
    expect(hayDiscrepancia(res("x", 0, 2, 1))).toBe(false);
  });

  it("filtra por área y por discrepancia, y une cada resultado con su función", () => {
    const filas = (area: string, soloDiscrepancias: boolean) =>
      filtrarResultados(FUNCIONES, RESULTADOS, { area, soloDiscrepancias }).map(
        (x) => x.funcion.id,
      );
    expect(filas("", false)).toEqual(["EXP-008", "EXP-014", "EXP-016", "EXP-017"]);
    expect(filas("a2", false)).toEqual(["EXP-016", "EXP-017"]);
    expect(filas("", true)).toEqual(["EXP-008", "EXP-017"]);
    expect(filas("a2", true)).toEqual(["EXP-017"]);
  });
});
