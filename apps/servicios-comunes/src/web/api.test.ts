import { describe, expect, it } from "vitest";
import { urlApi } from "./api";

describe("urlApi", () => {
  it("cuelga la API de la base de la web: detrás de la puerta, bajo /desarrollo/", () => {
    expect(urlApi("/api/me", "/desarrollo/")).toBe("/desarrollo/api/me");
  });

  it("sin prefijo, la API cuelga de la raíz", () => {
    expect(urlApi("/api/me", "/")).toBe("/api/me");
  });

  it("por defecto usa la base de Vite", () => {
    expect(urlApi("/api/me")).toBe(`${import.meta.env.BASE_URL}api/me`);
  });
});
