import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.js";

/* S1: `CORREO_ERRORES`, opcional; una dirección o varias separadas por «;»; si algo no es una dirección, no arranca. */
const BASE = { DATABASE_URL: "postgres://x@127.0.0.1/x", SESSION_SECRET: "s".repeat(40) };
const cargar = (extra: Record<string, string>) => loadConfig({ ...BASE, ...extra });

describe("CORREO_ERRORES", () => {
  it("sin definir, vacía o en blanco, la función está apagada", () => {
    expect(cargar({}).correoErrores).toBeUndefined();
    expect(cargar({ CORREO_ERRORES: "" }).correoErrores).toBeUndefined();
    expect(cargar({ CORREO_ERRORES: "   " }).correoErrores).toBeUndefined();
  });

  it("con una dirección, queda esa dirección", () => {
    expect(cargar({ CORREO_ERRORES: "errores@ejemplo.invalid" }).correoErrores).toBe(
      "errores@ejemplo.invalid",
    );
  });

  it("con varias separadas por «;», quedan todas, sin espacios ni huecos", () => {
    expect(
      cargar({ CORREO_ERRORES: " a@ejemplo.invalid ; b@ejemplo.invalid;" }).correoErrores,
    ).toBe("a@ejemplo.invalid;b@ejemplo.invalid");
  });

  it.each([
    "sin-arroba",
    "a@ejemplo.invalid;sin-arroba",
    "a@ejemplo.invalid;;sin-arroba",
    ";",
    "a@ejemplo.invalid; sin-arroba ;b@ejemplo.invalid",
  ])("«%s» no vale: no arranca, lo dice por el nombre y no repite el valor", (valor) => {
    let mensaje = "";
    try {
      cargar({ CORREO_ERRORES: valor });
    } catch (error) {
      mensaje = String((error as Error).message);
    }
    expect(mensaje).toContain("CORREO_ERRORES");
    expect(mensaje).not.toContain("sin-arroba");
  });

  it("las demás variables siguen leyéndose igual", () => {
    const c = cargar({ CORREO_ERRORES: "a@ejemplo.invalid", CORREO_DESTINATARIOS: "reales" });
    expect(c.correo.enPruebas).toBe(false);
    expect(c.enlaceCorreo).toBeUndefined();
  });
});
