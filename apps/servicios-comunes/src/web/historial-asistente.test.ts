import { describe, expect, it } from "vitest";
import { type Movimiento, movimientoSchema } from "../shared/tablero";
import { viaAsistente } from "./historial";

const mov = (extra: Partial<Movimiento>): Movimiento => ({
  id: 1,
  momento: "2026-12-24T10:00:00.000Z",
  autor: "Persona Prueba01",
  actor: null,
  tipo: "comentario",
  de: null,
  a: null,
  ronda: null,
  texto: "Un comentario.",
  ...extra,
});

describe("viaAsistente", () => {
  it("dice «mediante su asistente» con el nombre del token entre comillas angulares", () => {
    expect(viaAsistente(mov({ asistente: "PC de casa" }))).toBe(
      "mediante su asistente «PC de casa»",
    );
  });

  it("sin asistente no dice nada: las filas de antes se pintan igual", () => {
    expect(viaAsistente(mov({}))).toBeNull();
  });

  it("el nombre, que lo escribió una persona, es texto: no se cambia ni se interpreta", () => {
    const hostil = `</b><img src=x onerror=alert(1)> "a" & 'b'`;
    expect(viaAsistente(mov({ asistente: hostil }))).toBe(`mediante su asistente «${hostil}»`);
  });

  it("el esquema del movimiento admite que falte `asistente` y lo conserva si viene", () => {
    const base = mov({});
    expect(movimientoSchema.parse(base)).not.toHaveProperty("asistente");
    expect(movimientoSchema.parse({ ...base, asistente: "PC de casa" }).asistente).toBe(
      "PC de casa",
    );
  });
});
