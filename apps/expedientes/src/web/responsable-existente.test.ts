import { describe, expect, it } from "vitest";
import { responsableExistente } from "./responsable-existente";

const lista = [
  {
    id: 11,
    usuarioId: 900005,
    nombre: "Tramitadora 03",
    esPreventa: false,
    jefeProyecto: true,
    avisos: false,
  },
  {
    id: 12,
    usuarioId: 900006,
    nombre: "Tramitadora 04",
    esPreventa: true,
    jefeProyecto: false,
    avisos: true,
  },
];

describe("responsableExistente (elegir a quien ya es responsable abre su edición, como el Access)", () => {
  it("devuelve la fila de quien ya es responsable, con su id de relación y sus casillas", () => {
    expect(responsableExistente(lista, 900006)).toEqual(lista[1]);
  });
  it("devuelve null si la persona no es responsable (alta normal)", () => {
    expect(responsableExistente(lista, 900007)).toBeNull();
  });
  it("devuelve null con la lista vacía", () => {
    expect(responsableExistente([], 900005)).toBeNull();
  });
});
