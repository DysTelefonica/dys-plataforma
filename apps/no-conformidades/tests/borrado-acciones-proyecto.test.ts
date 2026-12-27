import { expect, it } from "vitest";
import { numeroDe, titulosConservados } from "../src/server/borrado-acciones-proyecto.js";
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

it("si a la tarea o a su acción les falta el número, se dice, también cuando se repite", () => {
  expect(numeroDe({ numeroaccion: 1, naccion: 2 })).toBe("1.2");
  for (const [numeroaccion, naccion] of [
    [1, null],
    [null, 2],
    [null, null],
  ] as const) {
    const numero = numeroDe({ numeroaccion, naccion });
    expect(titulosConservados(de(numero, "Acta", "Acta"), [])).toEqual([
      "Acta (tarea sin número)",
      "Acta (tarea sin número, 2)",
    ]);
  }
});

it("hace falta la base entera, con su huella", () => {
  const huella = `12-${"0a".repeat(32)}`;
  const accion = { accion: "A", responsable: "", notas: "" };
  const tarea = {
    ...{ tarea: "T", inicio: "", finPrevisto: "", finReal: "" },
    ...{ responsable: "", notas: "" },
  };
  for (const [esquema, base] of [
    [borradoAccionSchema, accion],
    [borradoTareaSchema, tarea],
  ] as const) {
    const vale = (b: object) => esquema.safeParse({ base: b }).success;
    expect(vale({ ...base, huella })).toBe(true);
    expect(vale(base)).toBe(false);
    expect(vale({ huella })).toBe(false);
    for (const mala of ["", "12", huella.slice(0, -1), `x${huella}`, `${huella}\n`]) {
      expect(vale({ ...base, huella: mala }), mala).toBe(false);
    }
  }
});
