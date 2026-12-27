import { expect, it } from "vitest";
import { altaNcAuditoriaSchema } from "../src/shared/escritura-nc-auditoria.js";

const ALTA = {
  tipo: "NC",
  requiereAccion: "Sí",
  descripcion: "Descripción de prueba",
  causa: "Causa de prueba",
  puntoNorma: "4.2",
  responsable: "Persona Prueba03",
  requiereControlEficacia: "Sí",
  fechaApertura: "2026-03-10",
};
const camposMal = (cambios: object) => {
  const { error } = altaNcAuditoriaSchema.safeParse({ ...ALTA, ...cambios });
  return [...new Set(error?.issues.map((i) => i.path.join(".")))].toSorted();
};
const SIN_CONTROL = {
  requiereControlEficacia: "No",
  motivoNoRequiereControlEficacia: "Motivo",
};

it.each<[string, object]>([
  ["lo obligatorio", {}],
  ["255 caracteres", { puntoNorma: "p".repeat(255), responsable: "r".repeat(255) }],
  [
    "sin acciones ni control, con los dos motivos",
    {
      ...SIN_CONTROL,
      requiereAccion: "No",
      motivoNoAccion: "Motivo",
    },
  ],
])("vale con %s", (_caso, cambios) => {
  expect(camposMal(cambios)).toEqual([]);
});

it.each<[string, object, string[]]>([
  ["un tipo que no está en la lista", { tipo: "XX" }, ["tipo"]],
  ["un texto de más de 255", { puntoNorma: "p".repeat(256) }, ["puntoNorma"]],
  [
    "«No» a las acciones sin motivo y con control",
    { requiereAccion: "No", motivoNoAccion: " " },
    ["motivoNoAccion", "requiereControlEficacia"],
  ],
  [
    "«No» a las acciones y al control sin ningún motivo",
    { requiereAccion: "No", requiereControlEficacia: "No" },
    ["motivoNoAccion", "motivoNoRequiereControlEficacia"],
  ],
])("no vale %s", (_caso, cambios, campos) => {
  expect(camposMal(cambios)).toEqual(campos);
});
