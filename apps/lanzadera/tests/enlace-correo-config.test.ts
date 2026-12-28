import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/server/config.js";

/* S4 y S6: la dirección pública y el interruptor de la función, validados al arrancar. */
const BASE = { DATABASE_URL: "postgres://x@127.0.0.1/x", SESSION_SECRET: "s".repeat(40) };
const cargar = (extra: Record<string, string>) => loadConfig({ ...BASE, ...extra });

describe("ENLACE_POR_CORREO", () => {
  it("sin definir, o con cualquier valor que no sea «si», está apagada", () => {
    expect(cargar({}).enlaceCorreo).toBeUndefined();
    for (const valor of ["", "no", "SI", "Sí", "1", "true", "si ", " si"]) {
      const c = cargar({
        ENLACE_POR_CORREO: valor,
        DIRECCION_PUBLICA: "https://lanzadera.ejemplo.invalid",
      });
      expect(c.enlaceCorreo, valor).toBeUndefined();
    }
  });

  it("con «si» y la dirección, está encendida con esa dirección", () => {
    expect(
      cargar({ ENLACE_POR_CORREO: "si", DIRECCION_PUBLICA: "https://lanzadera.ejemplo.invalid" })
        .enlaceCorreo,
    ).toEqual({ direccionPublica: "https://lanzadera.ejemplo.invalid" });
  });

  it("con «si» y sin dirección, no arranca y lo dice", () => {
    expect(() => cargar({ ENLACE_POR_CORREO: "si" })).toThrow(/DIRECCION_PUBLICA/);
    expect(() => cargar({ ENLACE_POR_CORREO: "si", DIRECCION_PUBLICA: " " })).toThrow(
      /DIRECCION_PUBLICA/,
    );
  });
});

describe("DIRECCION_PUBLICA", () => {
  it.each([
    ["https://lanzadera.ejemplo.invalid", "https://lanzadera.ejemplo.invalid"],
    ["https://lanzadera.ejemplo.invalid/", "https://lanzadera.ejemplo.invalid"],
    ["https://lanzadera.ejemplo.invalid:8443", "https://lanzadera.ejemplo.invalid:8443"],
    ["http://localhost:8000", "http://localhost:8000"],
    ["http://127.0.0.1:8000/", "http://127.0.0.1:8000"],
    ["http://[::1]:8000", "http://[::1]:8000"],
  ])("«%s» vale y queda como origen", (valor, origen) => {
    const c = cargar({ ENLACE_POR_CORREO: "si", DIRECCION_PUBLICA: valor });
    expect(c.enlaceCorreo?.direccionPublica).toBe(origen);
  });

  it.each([
    "http://lanzadera.ejemplo.invalid",
    "ftp://lanzadera.ejemplo.invalid",
    "lanzadera.ejemplo.invalid",
    "https://",
    "https://lanzadera.ejemplo.invalid/ruta",
    "https://lanzadera.ejemplo.invalid/?a=1",
    "https://lanzadera.ejemplo.invalid/#x",
    "https://usuario:clave@lanzadera.ejemplo.invalid",
    "https://lanzadera.ejemplo.invalid intruso",
  ])("«%s» no vale: no arranca, aunque la función esté apagada", (valor) => {
    expect(() => cargar({ DIRECCION_PUBLICA: valor })).toThrow(/DIRECCION_PUBLICA/);
    expect(() => cargar({ ENLACE_POR_CORREO: "si", DIRECCION_PUBLICA: valor })).toThrow(
      /DIRECCION_PUBLICA/,
    );
  });
});
