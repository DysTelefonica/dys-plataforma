import { expect, it } from "vitest";
import { titulosConservados } from "../src/server/borrado-acciones-proyecto.js";
import {
  borradoAccionSchema,
  borradoTareaSchema,
} from "../src/shared/borrado-acciones-proyecto.js";

const de = (tarea: string, ...titulos: string[]) =>
  titulos.map((documento) => ({ documento, tarea }));

it("un título que no se repite no cambia; las mayúsculas cuentan, como en el índice", () => {
  expect(titulosConservados(de("1.2", "Acta", "Informe"), ["ACTA", "Otro"])).toEqual([
    "Acta",
    "Informe",
  ]);
});

it("si ya está en la NC o se repite entre los que pasan, dice de qué tarea es", () => {
  expect(titulosConservados(de("1.2", "Acta"), ["Acta"])).toEqual(["Acta (tarea 1.2)"]);
  expect(titulosConservados([...de("1.1", "Acta"), ...de("1.2", "Acta")], [])).toEqual([
    "Acta (tarea 1.1)",
    "Acta (tarea 1.2)",
  ]);
  expect(titulosConservados(de("1.2", "Acta", "Acta"), [])).toEqual([
    "Acta (tarea 1.2)",
    "Acta (tarea 1.2, 2)",
  ]);
});

it("si ese también está cogido, en la NC o por otro de los que pasan, lleva un número", () => {
  const cogidos = ["Acta", "Acta (tarea 1.2)", "Acta (tarea 1.2, 2)"];
  expect(titulosConservados(de("1.2", "Acta"), cogidos)).toEqual(["Acta (tarea 1.2, 3)"]);
  expect(titulosConservados(de("1.2", "Acta", "Acta (tarea 1.2)"), ["Acta"])).toEqual([
    "Acta (tarea 1.2, 2)",
    "Acta (tarea 1.2)",
  ]);
});

it("no pasa de 255 caracteres, contados como en la base: se corta el título, no el final", () => {
  const largo = "😀".repeat(255);
  const [primero = "", segundo = ""] = titulosConservados(de("1.2", largo, largo), []);
  expect(primero).toBe(`${"😀".repeat(243)} (tarea 1.2)`);
  expect(segundo).toBe(`${"😀".repeat(240)} (tarea 1.2, 2)`);
  expect([[...primero].length, [...segundo].length]).toEqual([255, 255]);
});

it("hace falta la base entera y, de una acción, también sus tareas", () => {
  const base = { accion: "A", responsable: "", notas: "" };
  expect(borradoAccionSchema.safeParse({ base }).success).toBe(false);
  expect(borradoAccionSchema.safeParse({ base: { ...base, tareas: ["1"] } }).success).toBe(false);
  expect(borradoAccionSchema.safeParse({ base: { ...base, tareas: [] } }).success).toBe(true);
  expect(borradoTareaSchema.safeParse({ base: { tarea: "T" } }).success).toBe(false);
});
