import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eliminarAnexo, fetchAnexos, fetchMe, urlAnexo } from "./api";

/* La web puede servirse bajo un prefijo: las peticiones y los enlaces a la API lo llevan delante. */

let urls: string[];

beforeEach(() => {
  urls = [];
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(url);
    // Como lo responde el inicio de sesión provisional: la web enseña su formulario.
    return new Response(null, { status: 401, headers: { "x-inicio-de-sesion": "provisional" } });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe.each([
  ["/", ""],
  ["/expedientes/", "/expedientes"],
])("con la base %s", (base, prefijo) => {
  beforeEach(() => {
    vi.stubEnv("BASE_URL", base);
  });

  it("las peticiones llevan el prefijo una sola vez", async () => {
    await fetchMe();
    await expect(fetchAnexos(7)).rejects.toThrow("Error 401");
    await expect(eliminarAnexo(7, 3, false)).rejects.toThrow("Error 401");
    expect(urls).toEqual([
      `${prefijo}/api/me`,
      `${prefijo}/api/expedientes/7/anexos`,
      `${prefijo}/api/expedientes/7/anexos/3`,
    ]);
  });

  it("el enlace de un anexo lleva el prefijo", () => {
    expect(urlAnexo(7, 3)).toBe(`${prefijo}/api/expedientes/7/anexos/3`);
  });
});
