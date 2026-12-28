import { describe, expect, it } from "vitest";
import { codigoPostgres, soloElCodigo } from "../src/server/codigo-postgres.js";

/* S8b: del error de la base solo sale su código, nunca el mensaje ni los datos. */
describe("codigoPostgres", () => {
  it.each(["55P03", "42501", "42P01", "23505", "XX000", "P0001", "08006"])(
    "devuelve el código %s de un error de la base",
    (code) => {
      expect(codigoPostgres(Object.assign(new Error("dato@ejemplo.invalid"), { code }))).toBe(code);
    },
  );

  it.each([
    ["un error sin código", new Error("x")],
    ["un código del sistema", Object.assign(new Error("x"), { code: "ECONNREFUSED" })],
    ["un código de red corto", Object.assign(new Error("x"), { code: "EPIPE" })],
    [
      "un código de Fastify",
      Object.assign(new Error("x"), { code: "FST_ERR_CTP_INVALID_MEDIA_TYPE" }),
    ],
    ["un código que no es texto", { code: 42501 }],
    ["un texto", "55P03"],
    ["nada", undefined],
    ["null", null],
  ])("no devuelve nada con %s", (_nombre, error) => {
    expect(codigoPostgres(error)).toBeUndefined();
  });
});

describe("soloElCodigo", () => {
  it("con código, lo deja como único detalle", () => {
    expect(soloElCodigo(Object.assign(new Error("x"), { code: "55P03" }))).toEqual({
      details: { codigo_postgres: "55P03" },
    });
  });
  it("sin código, no añade nada", () => {
    expect(soloElCodigo(new Error("x"))).toEqual({});
  });
});
