import { expect, it } from "vitest";
import { edicionTareaSchema, tareaSchema } from "../src/shared/tareas-proyecto.js";

it("los textos se recortan, la tarea cambia los caracteres que cambia el Access y lo que falta es vacío", () => {
  expect(tareaSchema.parse({ tarea: " L'una; 'otra' ", notas: " n'; " })).toEqual({
    tarea: "Luna: otra",
    inicio: "",
    finPrevisto: "",
    finReal: "",
    responsable: "",
    notas: "n';",
  });
});

it("una fecha es un día que existe, AAAA-MM-DD, o vacía", () => {
  const mal = tareaSchema.safeParse({
    tarea: "Tarea",
    inicio: "2026-02-30",
    finPrevisto: "10/03/2026",
    finReal: 1,
  });
  expect(mal.error?.issues.map(({ path }) => path[0])).toEqual([
    "inicio",
    "finPrevisto",
    "finReal",
  ]);
  expect(tareaSchema.safeParse({ tarea: "Tarea", inicio: "2026-02-28" }).success).toBe(true);
});

it("la edición pide la base entera; sin motivo, o si no es un texto, es vacío", () => {
  const base = { tarea: "T", inicio: "", finPrevisto: "", finReal: "", responsable: "", notas: "" };
  expect(edicionTareaSchema.parse({ base, valores: {} }).motivo).toBe("");
  expect(edicionTareaSchema.parse({ base, valores: {}, motivo: 1 }).motivo).toBe("");
  expect(edicionTareaSchema.parse({ base, valores: {}, motivo: " M " }).motivo).toBe("M");
  const { notas: _, ...incompleta } = base;
  expect(edicionTareaSchema.safeParse({ base: incompleta, valores: {} }).success).toBe(false);
});
