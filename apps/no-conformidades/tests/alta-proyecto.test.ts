import { expect, it } from "vitest";
import { altaProyectoSchema } from "../src/shared/alta-proyecto.js";

const ALTA = {
  idExpediente: 1,
  descripcion: "Descripción de prueba",
  causa: "Causa de prueba",
  idTipo: 2,
  fechaApertura: "2026-03-10",
  detectadoPor: "Provedor",
  entidadResponsable: "Telefónica",
  responsableCalidad: "Persona Prueba03",
  requiereControlEficacia: "Sí",
};
const camposMal = (cambios: object) => {
  const { error } = altaProyectoSchema.safeParse({ ...ALTA, ...cambios });
  return [...new Set(error?.issues.map((i) => i.path.join(".")))];
};

it("basta con lo obligatorio; lo opcional puede faltar o ir vacío", () => {
  expect(camposMal({})).toEqual([]);
  const vacios = ["jefeProyecto", "fechaPrevistaControlEficacia", "controlEficacia", "vehiculo"];
  expect(camposMal(Object.fromEntries(vacios.map((c) => [c, "  "])))).toEqual([]);
});

it("los textos se recortan, y la descripción pierde los apóstrofos y cambia «;» por «:»", () => {
  const leida = altaProyectoSchema.parse({ ...ALTA, descripcion: " L'una; 'otra' ", causa: " c " });
  expect([leida.descripcion, leida.causa]).toEqual(["Luna: otra", "c"]);
});

it.each<[string, object, string[]]>([
  ["un texto de solo espacios", { descripcion: "  ", causa: "\n " }, ["descripcion", "causa"]],
  ["una descripción que se queda vacía", { descripcion: "'" }, ["descripcion"]],
  ["un día que no existe", { fechaApertura: "2026-02-30" }, ["fechaApertura"]],
  ["una fecha con otro formato", { fechaApertura: "10/03/2026" }, ["fechaApertura"]],
  ["un origen que no está en la lista", { detectadoPor: "Proveedor" }, ["detectadoPor"]],
  ["una entidad que no está en la lista", { entidadResponsable: "RAC" }, ["entidadResponsable"]],
  ["«si» sin tilde", { requiereControlEficacia: "si" }, ["requiereControlEficacia"]],
  [
    "256 caracteres",
    { vehiculo: "v".repeat(256), concesion: "c".repeat(256) },
    ["vehiculo", "concesion"],
  ],
  [
    "un «No» sin motivo, a la vez que lo demás",
    { requiereControlEficacia: "No", motivoNoRequiereControlEficacia: " ", causa: "" },
    ["causa", "motivoNoRequiereControlEficacia"],
  ],
])("no vale %s", (_caso, cambios, campos) => {
  expect(camposMal(cambios)).toEqual(campos);
});

it("vale una fecha de apertura futura, como en el Access, y un texto de 255 caracteres", () => {
  expect(camposMal({ fechaApertura: "2099-12-31", vehiculo: "v".repeat(255) })).toEqual([]);
});
