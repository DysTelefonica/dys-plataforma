import { expect, it } from "vitest";
import { accionSchema } from "../src/shared/acciones-proyecto.js";
import { altaProyectoSchema } from "../src/shared/alta-proyecto.js";
import { controlEficaciaSchema } from "../src/shared/control-eficacia.js";
import { borradoSchema, notaSchema } from "../src/shared/notas-borrado-proyecto.js";
import { edicionTareaSchema, tareaSchema } from "../src/shared/tareas-proyecto.js";
import { conSaltos } from "../src/shared/texto.js";

it.each([
  ["del navegador", "a\nb\n\nc"],
  ["del Access", "a\r\nb\r\n\r\nc"],
  ["mezclados", "a\rb\n\r\nc"],
])("los saltos %s quedan como los del Access", (_caso, texto) => {
  expect(conSaltos(texto)).toBe("a\r\nb\r\n\r\nc");
});

it("todo lo que se escribe en varias líneas se guarda así, sin espacios alrededor", () => {
  const escrito = " a\nb \n";
  const guardado = "a\r\nb";
  const alta = altaProyectoSchema.shape;
  const control = controlEficaciaSchema.shape.valores.shape;
  for (const campo of [
    alta.descripcion,
    alta.causa,
    alta.controlEficacia,
    alta.motivoNoRequiereControlEficacia,
    control.control,
    control.resultado,
    accionSchema.shape.accion,
    accionSchema.shape.notas,
    tareaSchema.shape.tarea,
    tareaSchema.shape.notas,
    edicionTareaSchema.shape.motivo,
    notaSchema.shape.nota,
    borradoSchema.shape.motivo,
  ]) {
    expect(campo.parse(escrito)).toBe(guardado);
  }
});
